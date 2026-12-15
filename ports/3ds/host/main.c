/*
 * ff7-3ds-spike: a minimal libretro frontend for the New 3DS (#321).
 *
 * Links the pinned PCSX ReARMed libretro static library (ports/3ds/build.sh,
 * #320), shows the picture on the top screen, maps the physical pad to the
 * RetroPad, and prints speed figures plus gameState on the bottom screen. It
 * also appends one CSV line a second to sdmc:/ff7-3ds/spike-log.csv, so the
 * owner can report numbers without copying them off the screen.
 *
 * It is a speed probe, not a frontend: no touch UI and no save states. Since
 * #357 it can switch between core option presets (presets.c; from
 * sdmc:/ff7-3ds/presets.txt or the built-in list) and turn audio output
 * (ndsp) on and off while running, so one device run compares several
 * settings. Game facts (addresses, value labels) come only from
 * semantic/addresses.json through the generated semantic_addresses.h.
 * The disc image is chosen at run time from the SD card; nothing from the
 * game is built in.
 *
 * Original project code, GPL-2.0-or-later.
 */
#include <3ds.h>
#include <dirent.h>
#include <stdarg.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <strings.h>
#include <sys/stat.h>

#include "libretro.h"
#include "presets.h"
#include "semantic_addresses.h"

#define APP_DIR      "sdmc:/ff7-3ds"
#define SYSTEM_DIR   APP_DIR "/system"
#define SAVE_DIR     APP_DIR "/saves"
#define CORE_LOG     APP_DIR "/core.log"
#define SPIKE_CSV    APP_DIR "/spike-log.csv"
#define FORCE_INTERP APP_DIR "/interpreter"   /* if this file exists: no dynarec */
#define PRESETS_FILE APP_DIR "/presets.txt"   /* optional; see presets.h for the format */

#define TOP_W 400
#define TOP_H 240
#define PSX_RAM_MASK 0x1FFFFFu

/* ---- symbols the core expects from its frontend ------------------------- */

/* Read by the core in retro_init: non-zero lets it map memory and run the
 * ARM dynarec (it needs svcControlProcessMemory). Set from the Luma3DS probe
 * below before retro_init. */
int __ctr_svchax = 0;
/* __heap_size and __linear_heap_size, which the core's log_mem_usage reads,
 * come from devkitARM's 3dsx_crt0. The core warns of a past out-of-memory below 1 MiB of stack. */
u32 __stacksize__ = 0x100000;

/* ---- state -------------------------------------------------------------- */

static FILE *core_log;
static PrintConsole bottom;
static enum retro_pixel_format pixel_format = RETRO_PIXEL_FORMAT_0RGB1555;
static u32 pad_bits;
static bool throttled = true;
static u64 blit_ticks_frame;
static int clear_frames = 2;
static unsigned last_w, last_h;
static char luma_info[48] = "no";

/* Core option presets (#357). */
static preset_set_t presets;
static int preset_idx;
static bool options_dirty;
static char presets_source[96] = "built-in";
/* The core's own option list (key and default), copied from SET_VARIABLES:
 * a key the active preset doesn't set must go back to its default when the
 * preset changes, because the core keeps the old value on "no answer". */
#define CORE_OPT_MAX 128
static struct { char key[PRESET_KEY_LEN]; char def[PRESET_VALUE_LEN]; } core_opts[CORE_OPT_MAX];
static int core_opt_count;

/* Audio output through ndsp (#357). */
#define AUDIO_BUFS   8
#define AUDIO_FRAMES 2048
static ndspWaveBuf audio_wbuf[AUDIO_BUFS];
static s16 *audio_mem;
static bool audio_ok, audio_on;
static const char *audio_why = "";
static int audio_next;
static u64 audio_ticks_frame;
static u32 audio_dropped;

static const struct { u32 key; unsigned id; } PAD_MAP[] = {
  /* Same positions as the PS1 pad: 3DS B/A/Y/X sit where Cross/Circle/Square/Triangle do. */
  { KEY_B, RETRO_DEVICE_ID_JOYPAD_B },     { KEY_A, RETRO_DEVICE_ID_JOYPAD_A },
  { KEY_Y, RETRO_DEVICE_ID_JOYPAD_Y },     { KEY_X, RETRO_DEVICE_ID_JOYPAD_X },
  { KEY_L, RETRO_DEVICE_ID_JOYPAD_L },     { KEY_R, RETRO_DEVICE_ID_JOYPAD_R },
  { KEY_ZL, RETRO_DEVICE_ID_JOYPAD_L2 },   { KEY_ZR, RETRO_DEVICE_ID_JOYPAD_R2 },
  { KEY_START, RETRO_DEVICE_ID_JOYPAD_START }, { KEY_SELECT, RETRO_DEVICE_ID_JOYPAD_SELECT },
  /* KEY_UP etc. are D-pad OR circle pad in libctru. */
  { KEY_UP, RETRO_DEVICE_ID_JOYPAD_UP },   { KEY_DOWN, RETRO_DEVICE_ID_JOYPAD_DOWN },
  { KEY_LEFT, RETRO_DEVICE_ID_JOYPAD_LEFT }, { KEY_RIGHT, RETRO_DEVICE_ID_JOYPAD_RIGHT },
};

static inline double ticks_ms(u64 t) { return (double)t * 1000.0 / SYSCLOCK_ARM11; }

/* ---- libretro callbacks ------------------------------------------------- */

static void log_cb(enum retro_log_level level, const char *fmt, ...)
{
  static const char *names[] = { "debug", "info", "warn", "error" };
  va_list ap;
  if (!core_log) return;
  fprintf(core_log, "[%s] ", (unsigned)level < 4 ? names[level] : "?");
  va_start(ap, fmt);
  vfprintf(core_log, fmt, ap);
  va_end(ap);
  fflush(core_log);
}

/* SET_VARIABLES entries are "key" and "Description; default|other|...". The
 * strings are the core's temporaries, so copy what is needed. */
static void capture_core_options(const struct retro_variable *vars)
{
  core_opt_count = 0;
  for (; vars && vars->key && core_opt_count < CORE_OPT_MAX; vars++) {
    const char *def = vars->value ? strstr(vars->value, "; ") : NULL;
    size_t n;
    if (!def || strlen(vars->key) >= PRESET_KEY_LEN) continue;
    def += 2;
    n = strcspn(def, "|");
    if (n == 0 || n >= PRESET_VALUE_LEN) continue;
    strcpy(core_opts[core_opt_count].key, vars->key);
    memcpy(core_opts[core_opt_count].def, def, n);
    core_opts[core_opt_count].def[n] = '\0';
    core_opt_count++;
  }
}

static const char *core_option_default(const char *key)
{
  int i;
  for (i = 0; i < core_opt_count; i++)
    if (strcmp(core_opts[i].key, key) == 0) return core_opts[i].def;
  return NULL;
}

static bool environment_cb(unsigned cmd, void *data)
{
  switch (cmd) {
  case RETRO_ENVIRONMENT_GET_SYSTEM_DIRECTORY:
    *(const char **)data = SYSTEM_DIR;
    return true;
  case RETRO_ENVIRONMENT_GET_SAVE_DIRECTORY:
    *(const char **)data = SAVE_DIR;
    return true;
  case RETRO_ENVIRONMENT_SET_PIXEL_FORMAT: {
    enum retro_pixel_format f = *(const enum retro_pixel_format *)data;
    if (f != RETRO_PIXEL_FORMAT_RGB565 && f != RETRO_PIXEL_FORMAT_XRGB8888) return false;
    pixel_format = f;
    return true;
  }
  case RETRO_ENVIRONMENT_GET_LOG_INTERFACE:
    ((struct retro_log_callback *)data)->log = log_cb;
    return true;
  case RETRO_ENVIRONMENT_GET_CAN_DUPE:
    *(bool *)data = true;
    return true;
  case RETRO_ENVIRONMENT_GET_VARIABLE_UPDATE:
    *(bool *)data = options_dirty;
    options_dirty = false;
    return true;
  case RETRO_ENVIRONMENT_SET_VARIABLES:
    capture_core_options(data);
    return true;
  case RETRO_ENVIRONMENT_GET_VARIABLE: {
    struct retro_variable *var = data;
    const char *v;
    if (!var || !var->key) return false;
    v = preset_value(&presets, preset_idx, var->key);
    /* Not set by this preset but set by another: answer the core's default. */
    if (!v && presets_mention(&presets, var->key)) v = core_option_default(var->key);
    var->value = v;
    return v != NULL;
  }
  case RETRO_ENVIRONMENT_SET_MESSAGE: {
    const struct retro_message *m = data;
    if (m && m->msg) log_cb(RETRO_LOG_INFO, "message: %s\n", m->msg);
    return true;
  }
  case RETRO_ENVIRONMENT_SET_INPUT_DESCRIPTORS:
  case RETRO_ENVIRONMENT_SET_CONTROLLER_INFO:
  case RETRO_ENVIRONMENT_SET_PERFORMANCE_LEVEL:
    return true;
  default:
    /* Everything else is unsupported. That includes the newer core options
     * interfaces, so the core falls back to SET_VARIABLES / GET_VARIABLE. */
    return false;
  }
}

/* Top framebuffer: 240x400 RGB565, column-major, (x, y) at fb[x * 240 + 239 - y]. */
static void video_cb(const void *data, unsigned w, unsigned h, size_t pitch)
{
  static u16 xmap[TOP_W];
  static u16 ymap[TOP_H];
  u64 t0 = svcGetSystemTick();
  unsigned out_w, out_h, x0, y0, x, y;
  u16 *fb;

  if (!data || w == 0 || h == 0) return;   /* duplicated frame */
  if (w != last_w || h != last_h) {
    last_w = w;
    last_h = h;
    clear_frames = 2;   /* both buffers of the double-buffered top screen */
  }
  out_w = w > TOP_W ? TOP_W : w;
  out_h = h > TOP_H ? TOP_H : h;
  for (x = 0; x < out_w; x++) xmap[x] = (u16)(x * w / out_w);
  for (y = 0; y < out_h; y++) ymap[y] = (u16)(y * h / out_h);
  x0 = (TOP_W - out_w) / 2;
  y0 = (TOP_H - out_h) / 2;

  fb = (u16 *)gfxGetFramebuffer(GFX_TOP, GFX_LEFT, NULL, NULL);
  if (clear_frames > 0) {
    memset(fb, 0, TOP_W * TOP_H * 2);
    clear_frames--;
  }
  if (pixel_format == RETRO_PIXEL_FORMAT_XRGB8888) {
    for (x = 0; x < out_w; x++) {
      u16 *col = fb + (x0 + x) * TOP_H + (TOP_H - 1 - y0);
      const u32 *src = (const u32 *)data + xmap[x];
      for (y = 0; y < out_h; y++) {
        u32 p = *(const u32 *)((const u8 *)src + ymap[y] * pitch);
        col[-(int)y] = (u16)(((p >> 8) & 0xF800) | ((p >> 5) & 0x07E0) | ((p >> 3) & 0x001F));
      }
    }
  } else {
    for (x = 0; x < out_w; x++) {
      u16 *col = fb + (x0 + x) * TOP_H + (TOP_H - 1 - y0);
      const u16 *src = (const u16 *)data + xmap[x];
      for (y = 0; y < out_h; y++)
        col[-(int)y] = *(const u16 *)((const u8 *)src + ymap[y] * pitch);
    }
  }
  blit_ticks_frame += svcGetSystemTick() - t0;
}

/* ---- audio (ndsp, one stereo PCM16 channel) ----------------------------- */

static void audio_init(void)
{
  float mix[12] = { 1.0f, 1.0f };
  int i;
  /* ndsp needs the DSP firmware dump (sdmc:/3ds/dspfirm.cdc). */
  if (R_FAILED(ndspInit())) { audio_why = "ndspInit failed (no dspfirm.cdc?)"; return; }
  audio_mem = linearAlloc(AUDIO_BUFS * AUDIO_FRAMES * 2 * sizeof(s16));
  if (!audio_mem) { ndspExit(); audio_why = "no linear memory"; return; }
  ndspSetOutputMode(NDSP_OUTPUT_STEREO);
  ndspChnReset(0);
  ndspChnSetInterp(0, NDSP_INTERP_LINEAR);
  ndspChnSetRate(0, 44100.0f);
  ndspChnSetFormat(0, NDSP_FORMAT_STEREO_PCM16);
  ndspChnSetMix(0, mix);
  memset(audio_wbuf, 0, sizeof(audio_wbuf));
  for (i = 0; i < AUDIO_BUFS; i++) audio_wbuf[i].data_pcm16 = audio_mem + i * AUDIO_FRAMES * 2;
  audio_ok = true;
}

static void audio_exit(void)
{
  if (!audio_ok) return;
  ndspChnWaveBufClear(0);
  ndspExit();
  linearFree(audio_mem);
  audio_ok = false;
}

static void audio_set(bool on)
{
  if (!audio_ok) return;
  if (!on) ndspChnWaveBufClear(0);
  audio_on = on;
}

static void audio_cb(int16_t left, int16_t right) { (void)left; (void)right; }

/* Queues the core's samples. When every buffer is still queued (the core is
 * ahead of real time, as when unthrottled), the rest is dropped and counted. */
static size_t audio_batch_cb(const int16_t *data, size_t frames)
{
  size_t left = frames;
  u64 t0;
  if (!audio_on) return frames;
  t0 = svcGetSystemTick();
  while (left > 0) {
    ndspWaveBuf *w = &audio_wbuf[audio_next];
    size_t n = left < AUDIO_FRAMES ? left : AUDIO_FRAMES;
    if (w->status == NDSP_WBUF_QUEUED || w->status == NDSP_WBUF_PLAYING) {
      audio_dropped += (u32)left;
      break;
    }
    memcpy(w->data_pcm16, data, n * 2 * sizeof(s16));
    w->nsamples = (u32)n;
    DSP_FlushDataCache(w->data_pcm16, (u32)(n * 2 * sizeof(s16)));
    ndspChnWaveBufAdd(0, w);
    audio_next = (audio_next + 1) % AUDIO_BUFS;
    data += n * 2;
    left -= n;
  }
  audio_ticks_frame += svcGetSystemTick() - t0;
  return frames;
}
static void input_poll_cb(void) {}

static int16_t input_state_cb(unsigned port, unsigned device, unsigned index, unsigned id)
{
  size_t i;
  (void)index;
  if (port != 0 || device != RETRO_DEVICE_JOYPAD) return 0;
  for (i = 0; i < sizeof(PAD_MAP) / sizeof(PAD_MAP[0]); i++)
    if (PAD_MAP[i].id == id) return (pad_bits & PAD_MAP[i].key) ? 1 : 0;
  return 0;
}

/* ---- semantic reads (addresses from semantic/addresses.json) ------------ */

static bool sem_read(unsigned index, int32_t *out)
{
  const sem_entry_t *e = &SEM_ENTRIES[index];
  const u8 *ram = retro_get_memory_data(RETRO_MEMORY_SYSTEM_RAM);
  size_t ram_size = retro_get_memory_size(RETRO_MEMORY_SYSTEM_RAM);
  u32 off = e->address & PSX_RAM_MASK, v = 0, i;
  if (!ram || off + e->size > ram_size) return false;
  for (i = 0; i < e->size; i++) v |= (u32)ram[off + i] << (8 * i);
  if (e->is_signed && e->size < 4 && (v & (1u << (8 * e->size - 1)))) v |= ~0u << (8 * e->size);
  *out = (int32_t)v;
  return true;
}

static const char *sem_label(unsigned index, int32_t value)
{
  const sem_entry_t *e = &SEM_ENTRIES[index];
  u32 i;
  for (i = 0; i < e->label_count; i++)
    if (e->labels[i].label && e->labels[i].value == value) return e->labels[i].label;
  return "?";
}

/* ---- presets ------------------------------------------------------------ */

static void load_presets(void)
{
  static char text[8192];
  char err[48];
  FILE *f = fopen(PRESETS_FILE, "rb");
  if (f) {
    size_t n = fread(text, 1, sizeof(text), f);
    int line;
    fclose(f);
    line = presets_parse(text, n, &presets, err, sizeof(err));
    if (line == 0) {
      snprintf(presets_source, sizeof(presets_source), "presets.txt");
      return;
    }
    snprintf(presets_source, sizeof(presets_source), "built-in (file: line %d %s)", line, err);
  }
  presets_parse(PRESETS_BUILTIN, strlen(PRESETS_BUILTIN), &presets, err, sizeof(err));
}

/* Preset keys the core doesn't offer: they do nothing, so say so in the log. */
static void log_unknown_keys(FILE *out)
{
  int p, i;
  if (!out || core_opt_count == 0) return;
  for (p = 0; p < presets.count; p++)
    for (i = 0; i < presets.presets[p].count; i++)
      if (!core_option_default(presets.presets[p].kv[i].key))
        fprintf(out, "# preset %s: option %s is not offered by this core (ignored)\n",
                presets.presets[p].name, presets.presets[p].kv[i].key);
}

/* ---- disc picker -------------------------------------------------------- */

static bool has_disc_ext(const char *name)
{
  static const char *exts[] = { ".cue", ".chd", ".pbp", ".m3u", ".bin", ".iso", ".img" };
  const char *dot = strrchr(name, '.');
  size_t i;
  if (!dot) return false;
  for (i = 0; i < sizeof(exts) / sizeof(exts[0]); i++)
    if (strcasecmp(dot, exts[i]) == 0) return true;
  return false;
}

static int cmp_names(const void *a, const void *b) { return strcasecmp(*(char *const *)a, *(char *const *)b); }

/* Returns a malloc'd path, or NULL if the user quit. */
static char *pick_disc(void)
{
  char *names[64];
  int count = 0, sel = 0, shown, i;
  bool redraw = true;
  DIR *d = opendir(APP_DIR);
  struct dirent *ent;

  while (d && (ent = readdir(d)) && count < 64)
    if (ent->d_name[0] != '.' && has_disc_ext(ent->d_name)) names[count++] = strdup(ent->d_name);
  if (d) closedir(d);
  qsort(names, count, sizeof(names[0]), cmp_names);
  shown = count < 16 ? count : 16;   /* one screen of names */

  while (aptMainLoop()) {
    u32 down;
    if (redraw) {
      consoleClear();
      printf("FF7 3DS speed spike (#321)\n\n");
      if (count == 0) {
        printf("No disc image found.\n\nPut your own .cue/.bin, .chd or .pbp\nin %s/\n\n", APP_DIR);
        printf("Optional BIOS: %s/\n\nSTART: quit\n", SYSTEM_DIR);
      } else {
        printf("Pick a disc image (D-pad, A),\nSTART: quit\n\n");
        printf("Boot preset (L/R): %s\x1b[K\n(%d from %.30s)\n\n", presets.presets[preset_idx].name,
               presets.count, presets_source);
        for (i = 0; i < shown; i++) printf("%c %.36s\n", i == sel ? '>' : ' ', names[i]);
      }
      redraw = false;
    }
    gfxFlushBuffers();
    gfxSwapBuffers();
    gspWaitForVBlank();
    hidScanInput();
    down = hidKeysDown();
    if (down & KEY_START) break;
    if (count == 0) continue;
    if (down & KEY_R) { preset_idx = (preset_idx + 1) % presets.count; redraw = true; }
    if (down & KEY_L) { preset_idx = (preset_idx + presets.count - 1) % presets.count; redraw = true; }
    if (down & KEY_DOWN) { sel = (sel + 1) % shown; redraw = true; }
    if (down & KEY_UP) { sel = (sel + shown - 1) % shown; redraw = true; }
    if (down & KEY_A) {
      char *path = malloc(strlen(APP_DIR) + strlen(names[sel]) + 2);
      sprintf(path, "%s/%s", APP_DIR, names[sel]);
      for (i = 0; i < count; i++) free(names[i]);
      return path;
    }
  }
  for (i = 0; i < count; i++) free(names[i]);
  return NULL;
}

/* ---- memory card (the core's libretro save RAM) ------------------------- */

static void srm_path(char *out, size_t n, const char *disc)
{
  const char *base = strrchr(disc, '/');
  snprintf(out, n, "%s/%s.srm", SAVE_DIR, base ? base + 1 : disc);
}

static void srm_io(const char *disc, bool save)
{
  char path[512];
  void *mem = retro_get_memory_data(RETRO_MEMORY_SAVE_RAM);
  size_t size = retro_get_memory_size(RETRO_MEMORY_SAVE_RAM);
  FILE *f;
  if (!mem || !size) return;
  srm_path(path, sizeof(path), disc);
  if ((f = fopen(path, save ? "wb" : "rb"))) {
    if (save) fwrite(mem, 1, size, f);
    else fread(mem, 1, size, f);
    fclose(f);
  }
}

/* ---- test pattern (#358, only in the -DSPIKE_TEST_PATTERN build) -------- */

#ifdef SPIKE_TEST_PATTERN
/* A synthetic picture sent through video_cb, the same blit the core's picture
 * takes, so an emulator run (ports/3ds/smoke.sh) can check channel order and
 * orientation without any game data. The default build has none of this.
 * The layout is mirrored in ports/3ds/smoke/check.mjs (expectedPattern). */
#define PATTERN_XRGB APP_DIR "/pattern-xrgb8888"   /* if this file exists: XRGB8888 frames */
#define PAT_W 320
#define PAT_H 240
#define PAT_STRIDE 352   /* pixels per source row: wider than PAT_W, to exercise pitch */

static void run_test_pattern(void)
{
  /* Eight 40-pixel bars: red, green, blue, white, yellow, cyan, magenta, and
   * a grey with only the top bit of each RGB565 field set (0x8410). */
  static const u8 BARS[8][3] = {
    { 31, 0, 0 }, { 0, 63, 0 }, { 0, 0, 31 }, { 31, 63, 31 },
    { 31, 63, 0 }, { 0, 63, 31 }, { 31, 0, 31 }, { 16, 32, 16 },
  };
  static union { u32 xrgb[PAT_STRIDE * PAT_H]; u16 rgb565[PAT_STRIDE * PAT_H]; } frame;
  struct stat st;
  bool xrgb = stat(PATTERN_XRGB, &st) == 0;
  unsigned x, y;

  pixel_format = xrgb ? RETRO_PIXEL_FORMAT_XRGB8888 : RETRO_PIXEL_FORMAT_RGB565;
  for (y = 0; y < PAT_H; y++) {
    for (x = 0; x < PAT_STRIDE; x++) {
      unsigned r = 31, g = 0, b = 31;   /* row padding: magenta, must never show */
      if (x < PAT_W) {
        const u8 *c = BARS[x / 40];
        r = c[0]; g = c[1]; b = c[2];
        /* Orientation marks: black square near the top-left corner, white
         * square near the bottom-right corner. */
        if (x >= 4 && x < 20 && y >= 4 && y < 20) r = g = b = 0;
        if (x >= 300 && x < 316 && y >= 220 && y < 236) { r = 31; g = 63; b = 31; }
      }
      if (xrgb)
        frame.xrgb[y * PAT_STRIDE + x] = ((u32)((r << 3) | (r >> 2)) << 16) | ((u32)((g << 2) | (g >> 4)) << 8) | ((b << 3) | (b >> 2));
      else
        frame.rgb565[y * PAT_STRIDE + x] = (u16)((r << 11) | (g << 5) | b);
    }
  }

  consoleClear();
  printf("FF7 3DS speed spike (#321)\n\nTest pattern (#358)\n%s %d x %d\n\nSTART: quit\n",
         xrgb ? "XRGB8888" : "RGB565", PAT_W, PAT_H);
  while (aptMainLoop()) {
    video_cb(&frame, PAT_W, PAT_H, PAT_STRIDE * (xrgb ? 4 : 2));
    gfxFlushBuffers();
    gfxSwapBuffers();
    gspWaitForVBlank();
    hidScanInput();
    if (hidKeysDown() & KEY_START) break;
  }
}
#endif

/* ---- main --------------------------------------------------------------- */

static void probe_svc_access(void)
{
  s64 v = 0;
  struct stat st;
  /* Luma3DS answers GetSystemInfo(0x10000, 0) with its version; a stock
   * kernel returns an error. Luma3DS also lifts the SVC access checks, which
   * the core's dynarec and memory mapping need. */
  if (R_SUCCEEDED(svcGetSystemInfo(&v, 0x10000, 0))) {
    snprintf(luma_info, sizeof(luma_info), "Luma3DS %d.%d.%d",
             (int)((v >> 24) & 0xFF), (int)((v >> 16) & 0xFF), (int)((v >> 8) & 0xFF));
    __ctr_svchax = 1;
  }
  if (stat(FORCE_INTERP, &st) == 0) {
    __ctr_svchax = 0;
    strncat(luma_info, " (forced off)", sizeof(luma_info) - strlen(luma_info) - 1);
  }
}

int main(void)
{
  struct retro_system_info sys = { 0 };
  struct retro_system_av_info av = { 0 };
  struct retro_game_info game = { 0 };
  bool is_new = false;
  char *disc;
  FILE *csv;
  u64 start, win_start, run_ticks = 0, run_max = 0, blit_ticks = 0, audio_ticks = 0, budget_ticks;
  u32 frames = 0, win_frames = 0, win_over = 0;
  double budget_ms;
  char desc[200];

  APT_CheckNew3DS(&is_new);
  osSetSpeedupEnable(true);   /* New 3DS: 804 MHz and the L2 cache */
  gfxInitDefault();
  gfxSetScreenFormat(GFX_TOP, GSP_RGB565_OES);
  gfxSetDoubleBuffering(GFX_TOP, true);
  consoleInit(GFX_BOTTOM, &bottom);

  mkdir(APP_DIR, 0777);
  mkdir(SYSTEM_DIR, 0777);
  mkdir(SAVE_DIR, 0777);
  core_log = fopen(CORE_LOG, "w");
  probe_svc_access();
  load_presets();
  audio_init();

#ifdef SPIKE_TEST_PATTERN
  run_test_pattern();
  goto out_gfx;
#endif
  disc = pick_disc();
  if (!disc) goto out_gfx;

  consoleClear();
  printf("Loading %s ...\n", disc);
  gfxFlushBuffers();
  gfxSwapBuffers();

  retro_set_environment(environment_cb);
  retro_set_video_refresh(video_cb);
  retro_set_audio_sample(audio_cb);
  retro_set_audio_sample_batch(audio_batch_cb);
  retro_set_input_poll(input_poll_cb);
  retro_set_input_state(input_state_cb);
  retro_init();
  retro_get_system_info(&sys);
  game.path = disc;
  if (!retro_load_game(&game)) {
    printf("\nThe core could not load the disc.\nSee %s\n\nSTART: quit\n", CORE_LOG);
    while (aptMainLoop()) {
      gspWaitForVBlank();
      hidScanInput();
      if (hidKeysDown() & KEY_START) break;
    }
    retro_deinit();
    goto out_disc;
  }
  retro_set_controller_port_device(0, RETRO_DEVICE_JOYPAD);
  retro_get_system_av_info(&av);
  srm_io(disc, false);
  budget_ms = 1000.0 / (av.timing.fps > 0 ? av.timing.fps : 59.94);
  budget_ticks = (u64)(budget_ms * SYSCLOCK_ARM11 / 1000.0);
  if (audio_ok && av.timing.sample_rate > 0) ndspChnSetRate(0, (float)av.timing.sample_rate);
  log_unknown_keys(core_log);

  csv = fopen(SPIKE_CSV, "a");
  if (csv) {
    fprintf(csv, "# %s %s, disc %s, new3ds=%d, svc=%s, exe sha1 expected %s\n",
            sys.library_name, sys.library_version, disc, is_new, luma_info, SEM_EXE_SHA1);
    fprintf(csv, "# presets from %s; audio %s%s; core options seen: %d\n", presets_source,
            audio_ok ? "available" : "unavailable: ", audio_why, core_opt_count);
    log_unknown_keys(csv);
    preset_describe(&presets, preset_idx, desc, sizeof(desc));
    fprintf(csv, "# boot preset %s: %s\n", presets.presets[preset_idx].name, desc);
    fprintf(csv, "t_s,frames,fps,run_avg_ms,run_max_ms,blit_avg_ms,budget_ms,left_ms,left_pct,throttled,width,height,gameState,prevGameState,movieFrame,audio,audio_avg_ms,audio_dropped,over_budget,preset\n");
    fflush(csv);
  }

  consoleClear();
  start = win_start = svcGetSystemTick();
  while (aptMainLoop()) {
    u64 t0, t;
    u32 held;

    hidScanInput();
    held = hidKeysHeld();
    if ((held & (KEY_START | KEY_SELECT | KEY_L | KEY_R)) == (KEY_START | KEY_SELECT | KEY_L | KEY_R)) break;
    if (hidKeysDown() & KEY_TOUCH) {
      /* Bottom screen thirds: speed | next preset | audio. */
      touchPosition tp;
      bool changed = false;
      hidTouchRead(&tp);
      if (tp.px < 107) {
        throttled = !throttled;
      } else if (tp.px < 214) {
        preset_idx = (preset_idx + 1) % presets.count;
        options_dirty = true;   /* the core re-reads its options in the next retro_run */
        changed = true;
      } else if (audio_ok) {
        audio_set(!audio_on);
        changed = true;
      }
      if (changed) {
        /* Start a fresh window, so no log line mixes two settings. */
        if (csv) {
          preset_describe(&presets, preset_idx, desc, sizeof(desc));
          fprintf(csv, "# t=%.1f preset %s: %s; audio %d\n",
                  (double)(svcGetSystemTick() - start) / SYSCLOCK_ARM11,
                  presets.presets[preset_idx].name, desc, audio_on);
        }
        win_start = svcGetSystemTick();
        win_frames = win_over = 0;
        run_ticks = blit_ticks = audio_ticks = run_max = 0;
        audio_dropped = 0;
      }
    }
    pad_bits = held;

    blit_ticks_frame = audio_ticks_frame = 0;
    t0 = svcGetSystemTick();
    retro_run();
    t = svcGetSystemTick() - t0;
    if (t > budget_ticks) win_over++;   /* this frame, all in, missed its budget */
    t -= blit_ticks_frame + audio_ticks_frame;   /* emulation only */
    run_ticks += t;
    blit_ticks += blit_ticks_frame;
    audio_ticks += audio_ticks_frame;
    if (t > run_max) run_max = t;
    frames++;
    win_frames++;

    gfxFlushBuffers();
    gfxSwapBuffers();
    if (throttled) gspWaitForVBlank();

    if (svcGetSystemTick() - win_start >= SYSCLOCK_ARM11) {   /* about once a second */
      u64 now = svcGetSystemTick();
      double secs = (double)(now - win_start) / SYSCLOCK_ARM11;
      double fps = win_frames / secs;
      double run_avg = ticks_ms(run_ticks) / win_frames, blit_avg = ticks_ms(blit_ticks) / win_frames;
      double audio_avg = ticks_ms(audio_ticks) / win_frames;
      double left = budget_ms - run_avg - blit_avg - audio_avg;
      int32_t gs = 0, prev = 0, movie = 0;
      bool ok_gs = sem_read(SEM_GAME_STATE_INDEX, &gs);
      bool ok_prev = sem_read(SEM_PREV_GAME_STATE_INDEX, &prev);
      bool ok_movie = sem_read(SEM_MOVIE_FRAME_INDEX, &movie);

      printf("\x1b[1;1HFF7 3DS speed spike (#321)\x1b[K\n");
      printf("%s %s\x1b[K\n", sys.library_name, sys.library_version);
      printf("New 3DS: %s  svc: %s\x1b[K\n", is_new ? "yes" : "no", luma_info);
      printf("dynarec allowed: %s\x1b[K\n\n", __ctr_svchax ? "yes" : "no (interpreter)");
      printf("fps        %6.2f  (target %.2f)\x1b[K\n", fps, av.timing.fps);
      printf("emulation  %6.2f ms avg, %.2f max\x1b[K\n", run_avg, ticks_ms(run_max));
      printf("blit       %6.2f ms avg\x1b[K\n", blit_avg);
      printf("audio      %6.2f ms avg, %s\x1b[K\n", audio_avg,
             !audio_ok ? "unavailable" : audio_on ? "ON" : "off");
      printf("CPU left   %6.2f ms of %.2f (%.0f%%)\x1b[K\n", left, budget_ms, 100.0 * left / budget_ms);
      printf("over budget %u of %u frames\x1b[K\n", (unsigned)win_over, (unsigned)win_frames);
      printf("picture    %u x %u\x1b[K\n\n", last_w, last_h);
      printf("gameState  %d %s\x1b[K\n", (int)gs, ok_gs ? sem_label(SEM_GAME_STATE_INDEX, gs) : "(no RAM)");
      printf("previous   %d %s\x1b[K\n", (int)prev, ok_prev ? sem_label(SEM_PREV_GAME_STATE_INDEX, prev) : "(no RAM)");
      printf("movieFrame %ld\x1b[K\n\n", (long)movie);
      preset_describe(&presets, preset_idx, desc, sizeof(desc));
      printf("preset %d/%d: %s\x1b[K\n%.78s\x1b[K\n\n", preset_idx + 1, presets.count,
             presets.presets[preset_idx].name, desc);
      printf("speed: %s\x1b[K\n", throttled ? "vsync" : "UNTHROTTLED");
      printf("tap: left speed | mid preset | right audio\x1b[K\n");
      printf("quit: L+R+START+SELECT\x1b[K\n");
      printf("log: %s\x1b[K\n", SPIKE_CSV);
      (void)ok_movie;

      if (csv) {
        fprintf(csv, "%.1f,%lu,%.2f,%.3f,%.3f,%.3f,%.3f,%.3f,%.1f,%d,%u,%u,%ld,%ld,%ld,%d,%.3f,%lu,%u,%s\n",
                (double)(now - start) / SYSCLOCK_ARM11, (unsigned long)frames, fps, run_avg,
                ticks_ms(run_max), blit_avg, budget_ms, left, 100.0 * left / budget_ms, throttled,
                last_w, last_h, (long)gs, (long)prev, (long)movie, audio_on, audio_avg,
                (unsigned long)audio_dropped, (unsigned)win_over, presets.presets[preset_idx].name);
        fflush(csv);
      }
      win_start = now;
      win_frames = win_over = 0;
      run_ticks = blit_ticks = audio_ticks = run_max = 0;
      audio_dropped = 0;
    }
  }

  srm_io(disc, true);
  if (csv) fclose(csv);
  retro_unload_game();
  retro_deinit();
out_disc:
  free(disc);
out_gfx:
  audio_exit();
  if (core_log) fclose(core_log);
  gfxExit();
  return 0;
}
