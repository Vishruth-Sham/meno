import { execFile } from 'node:child_process'

/** Asks Preview to open a file and look for some words in it, the way Spotlight does. `open` cannot say what to look for. */
const SCRIPT = `ObjC.import('AppKit')
function run(a) {
  const D = $.NSAppleEventDescriptor, code = (s) => [...s].reduce((n, x) => n * 256 + x.charCodeAt(0), 0), how = $.NSWorkspaceOpenConfiguration.configuration
  const e = D.appleEventWithEventClassEventIDTargetDescriptorReturnIDTransactionID(code('aevt'), code('odoc'), $(), -1, 0), files = D.listDescriptor
  files.insertDescriptorAtIndex(D.descriptorWithFileURL($.NSURL.fileURLWithPath(a[1])), 0)
  e.setParamDescriptorForKeyword(files, code('----'))
  e.setParamDescriptorForKeyword(D.descriptorWithString(a[2]), code('stxt'))
  how.appleEvent = e
  $.NSWorkspace.sharedWorkspace.openApplicationAtURLConfigurationCompletionHandler($.NSURL.fileURLWithPath(a[0]), how, $())
  $.NSRunLoop.currentRunLoop.runUntilDate($.NSDate.dateWithTimeIntervalSinceNow(1))
}`
export const PREVIEW = '/System/Applications/Preview.app'
const run = (what: string, args: string[]): Promise<void> => new Promise((ok, no) => execFile(what, args, { timeout: 20_000 }, (e) => { if (e) no(new Error('macOS could not open it.')); else ok() }))
/** It is opened first, which also says whether it is still there. */
export async function lookInPreview(file: string, words: string, app = PREVIEW): Promise<void> {
  await run('/usr/bin/open', ['-a', app, file])
  // It is open by then, so a search that fails is no reason to say anything.
  if (words) await run('/usr/bin/osascript', ['-l', 'JavaScript', '-e', SCRIPT, app, file, words]).catch(() => {})
}
