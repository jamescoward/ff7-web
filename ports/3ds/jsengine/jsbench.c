/*
 * jsbench (#359): can the 3DS port run semantic/'s JavaScript unchanged?
 *
 * Embeds QuickJS and the project's JS (embed.c, generated), replays the
 * conformance fixtures, and times a few per-frame calls. The same file
 * builds for the build host (a Tier 1 check that the embedding works) and as
 * a .3dsx for the New 3DS (the device timing, Tier 3). It needs no disc, no
 * core and no game data: all memory it reads is synthetic.
 *
 * Original project code, GPL-2.0-or-later. QuickJS is MIT (see the README).
 */
#include <stdarg.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "quickjs.h"
#include "embed.h"

#ifdef __3DS__
#include <3ds.h>
#include <sys/stat.h>
u32 __stacksize__ = 0x100000;   /* the JS parser recurses; 1 MiB, as the spike app */
static double now_us(void) { return (double)svcGetSystemTick() * 1000000.0 / SYSCLOCK_ARM11; }
#else
#include <time.h>
static double now_us(void)
{
  struct timespec ts;
  clock_gettime(CLOCK_MONOTONIC, &ts);
  return ts.tv_sec * 1000000.0 + ts.tv_nsec / 1000.0;
}
#endif

#ifndef QJS_VERSION
#define QJS_VERSION "?"   /* the build passes the pinned VERSION file */
#endif

static FILE *report;

static void out(const char *fmt, ...)
{
  char line[512];
  va_list ap;
  va_start(ap, fmt);
  vsnprintf(line, sizeof(line), fmt, ap);
  va_end(ap);
  printf("%s\n", line);
  if (report) fprintf(report, "%s\n", line);
#ifdef __3DS__
  gfxFlushBuffers();
  gfxSwapBuffers();
#endif
}

static JSValue js_print(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv)
{
  const char *s = argc > 0 ? JS_ToCString(ctx, argv[0]) : NULL;
  (void)this_val;
  if (s) { out("%s", s); JS_FreeCString(ctx, s); }
  return JS_UNDEFINED;
}

static JSValue js_now_us(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv)
{
  (void)this_val; (void)argc; (void)argv;
  return JS_NewFloat64(ctx, now_us());
}

static const embed_module_t *find_module(const char *name)
{
  int i;
  for (i = 0; i < EMBED_MODULE_COUNT; i++)
    if (strcmp(EMBED_MODULES[i].name, name) == 0) return &EMBED_MODULES[i];
  return NULL;
}

/* Module names are repository-relative paths; the engine's default
 * normaliser resolves "./" and "../" against the importing module's name. */
static JSModuleDef *module_loader(JSContext *ctx, const char *name, void *opaque)
{
  const embed_module_t *m = find_module(name);
  JSValue v;
  JSModuleDef *def;
  (void)opaque;
  if (!m) {
    JS_ThrowReferenceError(ctx, "module not embedded: %s", name);
    return NULL;
  }
  v = JS_Eval(ctx, m->text, m->len, name, JS_EVAL_TYPE_MODULE | JS_EVAL_FLAG_COMPILE_ONLY);
  if (JS_IsException(v)) return NULL;
  def = JS_VALUE_GET_PTR(v);
  JS_FreeValue(ctx, v);
  return def;
}

static void dump_exception(JSContext *ctx)
{
  JSValue e = JS_GetException(ctx);
  const char *s = JS_ToCString(ctx, e);
  JSValue stack = JS_GetPropertyStr(ctx, e, "stack");
  const char *st = JS_IsUndefined(stack) ? NULL : JS_ToCString(ctx, stack);
  out("exception: %s", s ? s : "?");
  if (st) { out("%s", st); JS_FreeCString(ctx, st); }
  if (s) JS_FreeCString(ctx, s);
  JS_FreeValue(ctx, stack);
  JS_FreeValue(ctx, e);
}

/* Returns 0 when every fixture matched. */
static int run_bench(void)
{
  JSRuntime *rt = JS_NewRuntime();
  JSContext *ctx;
  JSValue global, v;
  JSMemoryUsage mu;
  const embed_module_t *entry = find_module(EMBED_ENTRY);
  double t0 = now_us(), t1;
  int rc = 2, r;
  int32_t result = 1;

  if (!rt || !entry) { out("could not start the engine"); return 2; }
  JS_SetMemoryLimit(rt, 24u << 20);
  JS_SetMaxStackSize(rt, 768u << 10);
  ctx = JS_NewContext(rt);
  if (!ctx) { out("could not create a context"); JS_FreeRuntime(rt); return 2; }
  JS_SetModuleLoaderFunc(rt, NULL, module_loader, NULL);
  global = JS_GetGlobalObject(ctx);
  JS_SetPropertyStr(ctx, global, "__print", JS_NewCFunction(ctx, js_print, "__print", 1));
  JS_SetPropertyStr(ctx, global, "__now_us", JS_NewCFunction(ctx, js_now_us, "__now_us", 0));

  out("jsbench: QuickJS %s, %d modules, %lu bytes of JS, %d fixture files",
      QJS_VERSION, EMBED_MODULE_COUNT, EMBED_SOURCE_BYTES, EMBED_FIXTURE_FILES);
  /* Compile only first, so load (parse) time is reported apart from running. */
  v = JS_Eval(ctx, entry->text, entry->len, entry->name, JS_EVAL_TYPE_MODULE | JS_EVAL_FLAG_COMPILE_ONLY);
  if (JS_IsException(v)) { dump_exception(ctx); goto done; }
  t1 = now_us();
  out("load: %.1f ms to parse and link every module", (t1 - t0) / 1000.0);
  v = JS_EvalFunction(ctx, v);
  if (JS_IsException(v)) { dump_exception(ctx); goto done; }
  JS_FreeValue(ctx, v);
  for (;;) {
    JSContext *c2;
    r = JS_ExecutePendingJob(rt, &c2);
    if (r == 0) break;
    if (r < 0) { dump_exception(c2); goto done; }
  }
  v = JS_GetPropertyStr(ctx, global, "__result");
  if (JS_IsUndefined(v)) {
    out("the script did not finish (a rejected promise?)");
    if (JS_HasException(ctx)) dump_exception(ctx);
  } else {
    JS_ToInt32(ctx, &result, v);
    rc = result;
  }
  JS_FreeValue(ctx, v);
  out("total: %.1f ms", (now_us() - t0) / 1000.0);
  JS_ComputeMemoryUsage(rt, &mu);
  out("memory: %ld KiB allocated by the engine (%ld allocations), %ld KiB in use by JS values",
      (long)(mu.malloc_size / 1024), (long)mu.malloc_count, (long)(mu.memory_used_size / 1024));
done:
  JS_FreeValue(ctx, global);
  JS_FreeContext(ctx);
  JS_FreeRuntime(rt);
  return rc;
}

#ifdef __3DS__
int main(void)
{
  bool is_new = false;
  int rc;
  gfxInitDefault();
  consoleInit(GFX_TOP, NULL);
  APT_CheckNew3DS(&is_new);
  osSetSpeedupEnable(true);   /* New 3DS: 804 MHz and the L2 cache */
  mkdir("sdmc:/ff7-3ds", 0777);
  report = fopen("sdmc:/ff7-3ds/jsbench.txt", "w");
  out("FF7 3DS jsbench (#359). New 3DS: %s", is_new ? "yes" : "no");
  rc = run_bench();
  out("exit code %d. Report: sdmc:/ff7-3ds/jsbench.txt", rc);
  out("START: quit");
  if (report) fclose(report);
  report = NULL;
  while (aptMainLoop()) {
    gspWaitForVBlank();
    hidScanInput();
    if (hidKeysDown() & KEY_START) break;
  }
  gfxExit();
  return 0;
}
#else
int main(void) { return run_bench(); }
#endif
