/// Meno Highlights: tells Meno what is highlighted in Preview, and reads the pages around it. README.md in `mac/` says why it is an app of its own.
/// It looks at nothing but Preview, only while that is the app in front, and it only reads: it presses, types and records nothing.
import AppKit
import ApplicationServices
import PDFKit
import Security

let PREVIEW = "com.apple.Preview"

// MARK: - Talking to Meno, one JSON object on a line

final class Wire {
  private let fd: Int32
  private let out = DispatchQueue(label: "out")
  /// The process at the other end.
  private(set) var meno: pid_t = 0
  private var known = audit_token_t()
  init?(_ path: String) {
    fd = socket(AF_UNIX, SOCK_STREAM, 0)
    var on: Int32 = 1
    setsockopt(fd, SOL_SOCKET, SO_NOSIGPIPE, &on, socklen_t(MemoryLayout<Int32>.size))
    var to = sockaddr_un()
    to.sun_family = sa_family_t(AF_UNIX)
    guard fd >= 0, path.utf8.count < MemoryLayout.size(ofValue: to.sun_path) else { return nil }
    withUnsafeMutableBytes(of: &to.sun_path) { $0.copyBytes(from: path.utf8) }
    let size = socklen_t(MemoryLayout<sockaddr_un>.size)
    let ok = withUnsafePointer(to: &to) { $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { connect(fd, $0, size) } }
    // Meno speaks first. Only whoever took this call can do that, and from then on macOS names that one, and not whoever made the socket.
    if ok != 0 || !spoken() || !ours() { return nil }
  }
  private func spoken() -> Bool {
    var most = timeval(tv_sec: 10, tv_usec: 0), none = timeval(), c: UInt8 = 0
    setsockopt(fd, SOL_SOCKET, SO_RCVTIMEO, &most, socklen_t(MemoryLayout<timeval>.size))
    for _ in 0..<200 { if read(fd, &c, 1) != 1 { return false }; if c == 10 { setsockopt(fd, SOL_SOCKET, SO_RCVTIMEO, &none, socklen_t(MemoryLayout<timeval>.size)); return true } }
    return false
  }
  /// Who has the other end now.
  private func other() -> audit_token_t? {
    var token = audit_token_t(), size = socklen_t(MemoryLayout<audit_token_t>.size)
    return getsockopt(fd, SOL_LOCAL, LOCAL_PEERTOKEN, &token, &size) == 0 ? token : nil
  }
  /// It is still the one that was looked at. Asked before every word.
  private func same() -> Bool {
    guard let now = other() else { return false }
    return withUnsafeBytes(of: now) { a in withUnsafeBytes(of: known) { a.elementsEqual($0) } }
  }
  /**
   * What it may see is for Meno only. Whoever is at the other end is known by its signature, never by its name or where it is: it has to be
   * the very Meno this one was built for (`MENO`, in the file that `build.mjs` writes), as it runs and as it lies on the disk.
   */
  private func ours() -> Bool {
    var code: SecCode?, disk: SecStaticCode?, only: SecRequirement?
    guard var token = other() else { return false }
    let who = [kSecGuestAttributeAudit: withUnsafeBytes(of: &token) { Data($0) }] as CFDictionary
    guard SecRequirementCreateWithString("cdhash H\"\(MENO)\"" as CFString, [], &only) == errSecSuccess, let only,
          SecCodeCopyGuestWithAttributes(nil, who, [], &code) == errSecSuccess, let code, SecCodeCheckValidity(code, [], only) == errSecSuccess,
          SecCodeCopyStaticCode(code, [], &disk) == errSecSuccess, let disk,
          SecStaticCodeCheckValidity(disk, SecCSFlags(rawValue: kSecCSStrictValidate | kSecCSCheckNestedCode), only) == errSecSuccess else { return false }
    meno = audit_token_to_pid(token)
    known = token
    return same()
  }
  func say(_ o: [String: Any]) {
    guard let d = try? JSONSerialization.data(withJSONObject: o) else { return }
    out.async { [fd] in guard self.same() else { exit(0) }; (d + Data([10])).withUnsafeBytes { b in var at = 0; while at < b.count { let n = write(fd, b.baseAddress! + at, b.count - at); if n <= 0 { return }; at += n } } }
  }
  /// Ends when Meno does, however that happens.
  func listen(_ on: @escaping ([String: Any]) -> Void) {
    Thread.detachNewThread { [fd] in
      var rest = Data(), part = [UInt8](repeating: 0, count: 65536)
      while true {
        let n = read(fd, &part, part.count)
        if n <= 0 { exit(0) }
        rest.append(contentsOf: part[0..<n])
        while let i = rest.firstIndex(of: 10) {
          if let o = (try? JSONSerialization.jsonObject(with: rest[rest.startIndex..<i])) as? [String: Any] { on(o) }
          rest = Data(rest[rest.index(after: i)...])
        }
      }
    }
  }
}

// MARK: - What Preview says

func get(_ e: AXUIElement, _ name: String) -> CFTypeRef? { var v: CFTypeRef?; return AXUIElementCopyAttributeValue(e, name as CFString, &v) == .success ? v : nil }
func text(_ e: AXUIElement, _ name: String) -> String? { get(e, name) as? String }
func one(_ e: AXUIElement, _ name: String) -> AXUIElement? { guard let v = get(e, name), CFGetTypeID(v) == AXUIElementGetTypeID() else { return nil }; return (v as! AXUIElement) }
func many(_ e: AXUIElement, _ name: String) -> [AXUIElement] { get(e, name) as? [AXUIElement] ?? [] }
func frame(_ e: AXUIElement) -> CGRect? {
  guard let v = get(e, "AXFrame"), CFGetTypeID(v) == AXValueGetTypeID() else { return nil }
  var r = CGRect.zero
  return AXValueGetValue(v as! AXValue, .cgRect, &r) ? r : nil
}
func dict(_ r: CGRect) -> [String: Double] { ["x": r.minX, "y": r.minY, "w": r.width, "h": r.height] }

/// The highlight as it was found. `page`: which one it is on, from 0, by where the mouse let go.
struct Mark { var text: String; var path: String; var title: String; var window: CGRect; var view: CGRect; var page: Int?; var sheet: CGRect?; /** How many pages Preview tells of. */ var count = 0 }

final class Preview {
  /// Where the pages are in a window. It is looked for once.
  private var known: [(window: AXUIElement, pages: AXUIElement)] = []
  /// For a check on somebody's Mac: no PDF but the one with this name is looked at.
  var only: String?
  private func app() -> AXUIElement? {
    guard let a = NSWorkspace.shared.frontmostApplication, a.bundleIdentifier == PREVIEW else { return nil }
    let e = AXUIElementCreateApplication(a.processIdentifier)
    AXUIElementSetMessagingTimeout(e, 1)
    return e
  }
  /// Whether macOS lets this app ask Preview. It can be allowed for Preview alone, which the general question does not tell.
  func allowed() -> Bool {
    if AXIsProcessTrusted() { return true }
    guard let a = NSRunningApplication.runningApplications(withBundleIdentifier: PREVIEW).first else { return false }
    let e = AXUIElementCreateApplication(a.processIdentifier)
    AXUIElementSetMessagingTimeout(e, 1)
    var v: CFTypeRef?
    return AXUIElementCopyAttributeValue(e, kAXRoleAttribute as CFString, &v) == .success
  }
  private func pages(_ window: AXUIElement) -> AXUIElement? {
    if let k = known.first(where: { CFEqual($0.window, window) }), text(k.pages, kAXRoleAttribute) != nil { return k.pages }
    known.removeAll { CFEqual($0.window, window) }
    let skip: Set<String> = ["AXToolbar", "AXOutline", "AXTable", "AXMenuBar", "AXScrollBar", "AXButton", "AXStaticText", "AXImage", "AXPage"]
    var line = [window], seen = 0
    while !line.isEmpty, seen < 600 {
      let e = line.removeFirst()
      seen += 1
      let kids = many(e, kAXChildrenAttribute)
      if kids.first.flatMap({ text($0, kAXRoleAttribute) }) == "AXPage" { known.append((window, e)); if known.count > 20 { known.removeFirst() }; return e }
      line += kids.filter { !skip.contains(text($0, kAXRoleAttribute) ?? "") }
    }
    return nil
  }
  /// What is highlighted in the PDF in front. Nil when that is nothing, or no PDF.
  func mark(at mouse: CGPoint?) -> Mark? {
    guard let a = app(), let w = one(a, kAXFocusedWindowAttribute) ?? one(a, kAXMainWindowAttribute), let doc = text(w, kAXDocumentAttribute),
          let url = URL(string: doc), url.isFileURL, url.pathExtension.lowercased() == "pdf", only == nil || url.lastPathComponent == only, let box = frame(w) else { return nil }
    let focus = one(a, kAXFocusedUIElementAttribute), all = pages(w)
    // Words in a search box or a note on the page are no highlight.
    if let f = focus, ["AXTextField", "AXTextArea", "AXComboBox", "AXSearchField"].contains(text(f, kAXRoleAttribute) ?? "") { return nil }
    guard let s = [all, focus].lazy.compactMap({ $0 }).compactMap({ text($0, kAXSelectedTextAttribute) }).first(where: { !$0.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }) else { return nil }
    let scroll = all.flatMap { one($0, kAXParentAttribute) }.flatMap(frame) ?? box
    var m = Mark(text: s, path: url.path, title: text(w, kAXTitleAttribute) ?? "", window: box, view: scroll.intersection(box), page: nil, sheet: nil)
    if let all, let mouse, scroll.contains(mouse) {
      // The page under the mouse, or the nearest one when it was let go between two.
      var best = CGFloat(40)
      let sheets = many(all, kAXChildrenAttribute)
      m.count = sheets.count
      for (i, p) in sheets.enumerated() {
        guard let f = frame(p), f.maxY > scroll.minY - 60, f.minY < scroll.maxY + 60 else { continue }
        let d = max(0, max(f.minY - mouse.y, mouse.y - f.maxY)) + max(0, max(f.minX - mouse.x, mouse.x - f.maxX))
        if d < best { best = d; m.page = i; m.sheet = f }
        if d == 0 { break }
      }
    }
    return m
  }
}

// MARK: - Reading the PDF

/// Letters and numbers only, so that line ends, hyphens and joined letters make no difference.
func bare(_ s: String) -> String { String(String.UnicodeScalarView(s.precomposedStringWithCompatibilityMapping.lowercased().unicodeScalars.filter { CharacterSet.alphanumerics.contains($0) })) }

final class Reader {
  private var last: (path: String, at: Date?, doc: PDFDocument)?
  private func open(_ path: String) -> PDFDocument? {
    // This is where macOS asks whether the folder may be read, and waits for the answer.
    guard let at = (try? FileManager.default.attributesOfItem(atPath: path))?[.modificationDate] as? Date else { return nil }
    if let l = last, l.path == path, l.at == at { return l.doc }
    guard let doc = PDFDocument(url: URL(fileURLWithPath: path)), !doc.isLocked else { return nil }
    last = (path, at, doc)
    return doc
  }
  /// `near`: where it is likely to be, from 0, the likeliest first. `sure`: the first of them is where the mouse was, and not only what the window shows.
  /// `page` is only said when the words were found there, and it can be no other.
  /// `told`: how many pages Preview told of. When those are not all of them, counting them says nothing about which page it is.
  func around(_ path: String, _ marked: String, _ near: [Int], sure: Bool, told: Int? = nil, _ most: Int) -> [String: Any] {
    guard let doc = open(path), doc.pageCount > 0 else { return ["read": false] }
    let n = doc.pageCount, sure = sure && (told == nil || told == n), all = bare(marked), head = String(all.prefix(60)), begun = Date()
    var had: [Int: String] = [:]
    func words(_ i: Int) -> String { if let w = had[i] { return w }; let w = doc.page(at: i)?.string ?? ""; had[i] = w; return w }
    func has(_ i: Int) -> Bool {
      if all.isEmpty { return false }
      let w = bare(words(i))
      if w.contains(all) { return true }
      // It goes on to the next page: how it begins is here, at the end.
      guard i + 1 < n, all.count > 8 else { return false }
      let on = w + bare(words(i + 1))
      guard let r = on.range(of: all) ?? on.range(of: head) else { return false }
      return on.distance(from: on.startIndex, to: r.lowerBound) < w.count
    }
    let first = near.filter { $0 >= 0 && $0 < n }
    let likely = first.first(where: has) ?? first.flatMap { [$0 - 1, $0 + 1] }.filter { $0 >= 0 && $0 < n }.first(where: has)
    var found = sure ? likely : nil
    // Nobody could say where for certain, so all of it is looked through, and it counts when it is there once.
    if !sure {
      var hits: [Int] = [], i = 0
      while i < n, hits.count < 2, Date().timeIntervalSince(begun) < 0.5 { if has(i) { hits.append(i) }; i += 1 }
      if hits.count == 1, i == n { found = hits[0] }
    }
    guard let at = found ?? likely ?? first.first else { return ["read": true, "of": n] }
    // That page whole, then those before and after it, as far as there is room. What comes before matters more.
    var room = most, take: [Int: String] = [:]
    for i in [at, at - 1, at + 1, at - 2, at + 2, at - 3] where i >= 0 && i < n && room > 200 {
      let w = words(i).trimmingCharacters(in: .whitespacesAndNewlines)
      if w.isEmpty { continue }
      let cut = w.count <= room ? w : i < at ? "… " + w.suffix(room) : w.prefix(room) + " …"
      take[i] = cut
      room -= cut.count
    }
    var o: [String: Any] = ["read": true, "of": n, "pages": take.sorted { $0.key < $1.key }.map { ["n": $0.key + 1, "text": $0.value] as [String: Any] }]
    if let found { o["page"] = found + 1 }
    return o
  }
  /// All of its words, page by page, for a question that the pages around a highlight do not answer.
  func whole(_ path: String) -> [String: Any] {
    guard let doc = open(path) else { return ["read": false] }
    var all: [[String: Any]] = [], room = 6_000_000, to = 0
    let begun = Date()
    for i in 0..<doc.pageCount where room > 0 && Date().timeIntervalSince(begun) < 20 {
      autoreleasepool {
        let w = doc.page(at: i)?.string?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        if !w.isEmpty { all.append(["n": i + 1, "text": w]); room -= w.count }
        to = i + 1
      }
    }
    return ["read": true, "of": doc.pageCount, "to": to, "pages": all]
  }
}

// MARK: - The app

final class App: NSObject, NSApplicationDelegate {
  let wire: Wire, preview = Preview(), reader = Reader()
  /// Preview can take a moment to answer, and a PDF can wait for macOS to ask them. Neither holds up the other.
  let asks = DispatchQueue(label: "preview"), reads = DispatchQueue(label: "read"), wholes = DispatchQueue(label: "whole")
  /// A long PDF that is read whole does not hold up the pages around the next highlight.
  let slow = Reader()
  var down: CGPoint?, up: CGPoint?, own = false
  var watch: Any?, turn = 0, scrolled = 0, shown = false, spot: (page: Int, dx: Double, dy: Double, w: Double, text: String)?
  var may: Bool?, checks: Timer?
  /// The PDFs in which something was highlighted since this was started. The pages around a highlight are read of no other file.
  var marked: [String: Int] = [:]
  /// Those that Meno was asked about, also before. All of a PDF is read of no other file, whoever asks.
  var asked: [String] {
    get { UserDefaults.standard.stringArray(forKey: "asked") ?? [] }
    set { UserDefaults.standard.set(Array(newValue.suffix(1000)), forKey: "asked") }
  }
  init(_ wire: Wire) { self.wire = wire }

  func applicationDidFinishLaunching(_: Notification) {
    let c = NSWorkspace.shared.notificationCenter
    c.addObserver(forName: NSWorkspace.didActivateApplicationNotification, object: nil, queue: .main) { [weak self] _ in self?.front() }
    c.addObserver(forName: NSWorkspace.activeSpaceDidChangeNotification, object: nil, queue: .main) { [weak self] _ in self?.gone(); self?.front() }
    wire.listen { o in DispatchQueue.main.async { self.told(o) } }
    wire.say(["is": "here", "version": 1])
    tell()
    front()
  }
  /// Says whether macOS allows it, each time that changes.
  func tell() { asks.async { let ok = self.preview.allowed(); DispatchQueue.main.async { if ok != self.may { self.may = ok; self.wire.say(["is": "allowed", "yes": ok]); self.front() } } } }
  /// The mouse is only listened to while Preview is in front.
  func front() {
    let on = NSWorkspace.shared.frontmostApplication?.bundleIdentifier == PREVIEW
    wire.say(["is": "front", "yes": on])
    if on, may != true { tell() }
    if on, may == true, watch == nil {
      watch = NSEvent.addGlobalMonitorForEvents(matching: [.leftMouseDown, .leftMouseUp, .scrollWheel, .magnify]) { [weak self] e in self?.mouse(e.type) }
    } else if !on || may != true, let w = watch { NSEvent.removeMonitor(w); watch = nil; gone() }
  }
  /// Whether what is on top there is one of Meno's own windows, such as the dot. What is done in those is no highlight.
  func onMeno(_ at: CGPoint) -> Bool {
    let all = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] ?? []
    for w in all where w[kCGWindowOwnerPID as String] as? pid_t == wire.meno {
      if let b = w[kCGWindowBounds as String] as? NSDictionary, let r = CGRect(dictionaryRepresentation: b), r.contains(at), (w[kCGWindowLayer as String] as? Int ?? 0) > 0 { return true }
    }
    return false
  }
  func gone() { turn += 1; if shown { shown = false; wire.say(["is": "none"]) } }
  func mouse(_ type: NSEvent.EventType) {
    guard let at = CGEvent(source: nil)?.location else { return }
    switch type {
    case .leftMouseDown:
      own = onMeno(at)
      if own { return }
      down = at
      gone()
    case .leftMouseUp:
      if own { own = false; return }
      up = at
      turn += 1
      // Preview may still be taking it in, so it is asked again a little later.
      for wait in [0.03, 0.2] { let t = turn; DispatchQueue.main.asyncAfter(deadline: .now() + wait) { if t == self.turn { self.look(at, t) } } }
    default:
      // While it moves there is no telling where the words are. Once it stands still they are looked up again.
      guard spot != nil else { return }
      if shown { shown = false; wire.say(["is": "none"]) }
      scrolled += 1
      let s = scrolled, t = turn
      DispatchQueue.main.asyncAfter(deadline: .now() + 0.25) { if s == self.scrolled, t == self.turn { self.settle(t) } }
    }
  }
  /// `asked`: with the key, so it is said also when there is nothing.
  func look(_ at: CGPoint?, _ t: Int, asked: Bool = false) {
    asks.async {
      let m = self.preview.mark(at: at)
      DispatchQueue.main.async {
        guard t == self.turn else { return }
        guard var m else { self.tell(); self.spot = nil; if asked { self.wire.say(["is": "nothing"]) } else { self.gone(); self.turn = t }; return }
        if !asked, self.shown, self.spot?.text == m.text { return }
        // With the key, or after a click beside the pages, it was not the mouse that made the highlight. Where it let go of these same words is still known.
        let drawn = at != nil && self.down.map(m.view.contains) == true
        if !drawn, let s = self.spot, s.text == m.text { self.settle(t, asked: asked, or: m); return }
        if !drawn { m.page = nil; m.sheet = nil; self.spot = nil; self.send(m, nil, asked); return }
        if let at, let i = m.page, let s = m.sheet, s.width > 0 { self.spot = (i, (at.x - s.minX) / s.width, (at.y - s.minY) / s.width, s.width, m.text) } else { self.spot = nil }
        // Drawn beyond the edge: it ends where the pages do.
        self.send(m, at.map { CGPoint(x: min(max($0.x, m.view.minX), m.view.maxX), y: min(max($0.y, m.view.minY), m.view.maxY)) }, asked)
      }
    }
  }
  func send(_ m: Mark, _ at: CGPoint?, _ asked: Bool) {
    shown = true
    marked[m.path] = max(marked[m.path] ?? 0, m.count)
    var o: [String: Any] = ["is": "mark", "text": m.text, "path": m.path, "title": m.title, "window": dict(m.window), "view": dict(m.view), "asked": asked]
    if let at { o["at"] = ["x": at.x, "y": at.y] }
    // Drawn from its end to its beginning, so the mouse let go before the first word.
    if at != nil, let d = down, let u = up { o["back"] = u.y < d.y - 8 || (abs(u.y - d.y) <= 8 && u.x < d.x) }
    if let p = m.page { o["page"] = p }
    if let s = m.sheet { o["sheet"] = dict(s) }
    wire.say(o)
  }
  /// They have scrolled or zoomed: the end of the highlight moved along with its page.
  func settle(_ t: Int, asked: Bool = false, or other: Mark? = nil) {
    guard let s = spot else { return }
    asks.async {
      // Any place in the view finds the pages. Which one it was is known.
      guard var m = other ?? self.preview.mark(at: nil), m.text == s.text else { return }
      m.page = s.page
      guard let f = self.preview.sheet(s.page) else { if asked { DispatchQueue.main.async { if t == self.turn { self.send(m, nil, true) } } }; return }
      let at = CGPoint(x: f.minX + s.dx * f.width, y: f.minY + s.dy * f.width)
      m.sheet = f
      DispatchQueue.main.async { if t == self.turn { let seen = m.view.insetBy(dx: -4, dy: -4).contains(at); if seen || asked { self.send(m, seen ? at : nil, asked) } } }
    }
  }
  func told(_ o: [String: Any]) {
    // Whatever is asked gets an answer, so that Meno does not wait for one.
    func no(_ what: String) { var r: [String: Any] = ["is": what, "read": false]; r["id"] = o["id"]; wire.say(r) }
    switch o["do"] as? String {
    case "allow": // macOS shows its own question, once. After that it is only in System Settings.
      _ = AXIsProcessTrustedWithOptions(["AXTrustedCheckOptionPrompt": true, "AXTrustedCheckOptionTargetBundleIdentifier": PREVIEW] as CFDictionary)
      checks?.invalidate()
      var n = 0
      checks = Timer.scheduledTimer(withTimeInterval: 1, repeats: true) { [weak self] x in n += 1; self?.tell(); if self?.may == true || n > 600 { x.invalidate() } }
    case "check": may = nil; tell()
    case "look": turn += 1; look(nil, turn, asked: true)
    case "read":
      guard let path = o["path"] as? String, let words = o["text"] as? String, let told = marked[path] else { return no("pages") }
      if !asked.contains(path) { asked.append(path) }
      let near = o["near"] as? [Int] ?? [], most = o["most"] as? Int ?? 14_000
      reads.async { var r = self.reader.around(path, words, near, sure: o["sure"] as? Bool ?? false, told: told, most); r["is"] = "pages"; r["id"] = o["id"]; self.wire.say(r) }
    case "whole": // The PDF of a chat, also one from before Meno was started again.
      guard let path = o["path"] as? String, asked.contains(path), preview.only == nil || (path as NSString).lastPathComponent == preview.only else { return no("whole") }
      wholes.async { var r = self.slow.whole(path); r["is"] = "whole"; r["id"] = o["id"]; self.wire.say(r) }
    default: no("unknown")
    }
  }
}
extension Preview {
  func sheet(_ i: Int) -> CGRect? {
    guard let a = app(), let w = one(a, kAXFocusedWindowAttribute), let all = pages(w) else { return nil }
    let p = many(all, kAXChildrenAttribute)
    return i < p.count ? frame(p[i]) : nil
  }
}

#if TRY
// For tests: what it reads around some words, without Preview. try <pdf> <words> <sure 0 or 1> <most> [page, from 0]…
let a = CommandLine.arguments
var given = Reader().around(a[1], a[2], a.dropFirst(5).compactMap { Int($0) }, sure: a[3] == "1", Int(a[4])!)
print(String(data: try! JSONSerialization.data(withJSONObject: given), encoding: .utf8)!)
#else
guard CommandLine.arguments.count > 1, let wire = Wire(CommandLine.arguments[1]) else { exit(1) }
let app = NSApplication.shared, me = App(wire)
if CommandLine.arguments.count > 2 { me.preview.only = CommandLine.arguments[2] }
app.delegate = me
app.setActivationPolicy(.prohibited)
app.run()
#endif
