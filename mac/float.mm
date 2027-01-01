// For the windows that come over Preview: a click in one is no reason to bring Meno forward.
// Electron asks AppKit for that, but on macOS 27 the window server does not hear of it (github.com/electron/electron/issues/53889). This tells it.
#import <AppKit/AppKit.h>
#include <node_api.h>

@interface NSWindow (Meno)
- (void)_setPreventsActivation:(BOOL)on;
@end

static NSWindow *windowOf(napi_env env, napi_value v) {
  void *at = nullptr; size_t n = 0; bool is = false;
  if (napi_is_buffer(env, v, &is) != napi_ok || !is || napi_get_buffer_info(env, v, &at, &n) != napi_ok || n != sizeof(void *)) return nil;
  return [(__bridge NSView *)*(void **)at window];
}

/// still(handle): true when the window server was told.
static napi_value still(napi_env env, napi_callback_info info) {
  size_t n = 1; napi_value a[1], out; bool did = false;
  napi_get_cb_info(env, info, &n, a, nullptr, nullptr);
  NSWindow *w = n ? windowOf(env, a[0]) : nil;
  if (w && [w respondsToSelector:@selector(_setPreventsActivation:)]) { [w _setPreventsActivation:YES]; did = true; }
  napi_get_boolean(env, did, &out);
  return out;
}

/// pressed(handle, fn): each time the mouse goes down in that window, also when the page in it is not told.
static napi_value pressed(napi_env env, napi_callback_info info) {
  size_t n = 2; napi_value a[2];
  napi_get_cb_info(env, info, &n, a, nullptr, nullptr);
  NSWindow *w = n == 2 ? windowOf(env, a[0]) : nil;
  if (!w) return nullptr;
  static napi_ref fn = nullptr; static id watch = nil; static NSInteger number = 0;
  if (fn) napi_delete_reference(env, fn);
  napi_create_reference(env, a[1], 1, &fn);
  number = w.windowNumber;
  if (!watch) watch = [NSEvent addLocalMonitorForEventsMatchingMask:NSEventMaskLeftMouseDown handler:^NSEvent *(NSEvent *e) {
    if (e.windowNumber == number) {
      napi_handle_scope scope; napi_open_handle_scope(env, &scope);
      napi_value f, me; napi_get_reference_value(env, fn, &f); napi_get_global(env, &me);
      napi_make_callback(env, nullptr, me, f, 0, nullptr, nullptr);
      bool wrong = false; napi_is_exception_pending(env, &wrong);
      if (wrong) { napi_value e; napi_get_and_clear_last_exception(env, &e); }
      napi_close_handle_scope(env, scope);
    }
    return e;
  }];
  return nullptr;
}

NAPI_MODULE_INIT() {
  napi_value f;
  napi_create_function(env, "still", NAPI_AUTO_LENGTH, still, nullptr, &f); napi_set_named_property(env, exports, "still", f);
  napi_create_function(env, "pressed", NAPI_AUTO_LENGTH, pressed, nullptr, &f); napi_set_named_property(env, exports, "pressed", f);
  return exports;
}
