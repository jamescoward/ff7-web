/* Core option presets for the 3DS spike app (#357). See presets.h. */
#include "presets.h"

#include <stdio.h>
#include <string.h>

/* Option names and values are those of the pinned core
 * (frontend/libretro_core_options.h at the core/pins.env commit). The four
 * threading options exist in the platform=ctr build; whether each helps on a
 * New 3DS is what the device run measures. */
const char PRESETS_BUILTIN[] =
  "[defaults]\n"
  "\n"
  "[threads-off]\n"
  "pcsx_rearmed_drc_thread=disabled\n"
  "pcsx_rearmed_gpu_thread_rendering=disabled\n"
  "pcsx_rearmed_spu_thread=disabled\n"
  "\n"
  "[threads-on]\n"
  "pcsx_rearmed_drc_thread=enabled\n"
  "pcsx_rearmed_gpu_thread_rendering=enabled\n"
  "pcsx_rearmed_spu_thread=enabled\n"
  "pcsx_rearmed_3ds_appcputime=80\n"
  "\n"
  "[gpu-thread]\n"
  "pcsx_rearmed_drc_thread=disabled\n"
  "pcsx_rearmed_gpu_thread_rendering=enabled\n"
  "pcsx_rearmed_spu_thread=disabled\n"
  "\n"
  "[spu-full]\n"
  "pcsx_rearmed_spu_reverb=enabled\n"
  "pcsx_rearmed_spu_interpolation=simple\n"
  "\n"
  "[spu-cheap]\n"
  "pcsx_rearmed_spu_reverb=disabled\n"
  "pcsx_rearmed_spu_interpolation=off\n"
  "\n"
  "[frameskip-1]\n"
  "pcsx_rearmed_frameskip_type=fixed_interval\n"
  "pcsx_rearmed_frameskip_interval=1\n"
  "\n"
  "[underclock-45]\n"
  "pcsx_rearmed_psxclock=45\n"
  "\n"
  "[gpu-cheap]\n"
  "pcsx_rearmed_gpu_unai_fast_lighting=enabled\n"
  "pcsx_rearmed_dithering=disabled\n"
  "\n"
  "[fastest]\n"
  "pcsx_rearmed_drc_thread=enabled\n"
  "pcsx_rearmed_gpu_thread_rendering=enabled\n"
  "pcsx_rearmed_spu_thread=enabled\n"
  "pcsx_rearmed_3ds_appcputime=80\n"
  "pcsx_rearmed_spu_reverb=disabled\n"
  "pcsx_rearmed_spu_interpolation=off\n"
  "pcsx_rearmed_gpu_unai_fast_lighting=enabled\n"
  "pcsx_rearmed_dithering=disabled\n"
  "pcsx_rearmed_frameskip_type=fixed_interval\n"
  "pcsx_rearmed_frameskip_interval=1\n";

static int is_space(char c) { return c == ' ' || c == '\t' || c == '\r'; }

static int fail(preset_set_t *out, char *err, size_t err_len, int line, const char *why)
{
  out->count = 0;
  if (err && err_len) snprintf(err, err_len, "%s", why);
  return line;
}

/* Letters, digits, '_', '-', '.': enough for libretro keys and values, and
 * nothing that could break a CSV line. */
static int token_ok(const char *s, size_t n)
{
  size_t i;
  if (n == 0) return 0;
  for (i = 0; i < n; i++) {
    char c = s[i];
    if (!((c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') ||
          c == '_' || c == '-' || c == '.'))
      return 0;
  }
  return 1;
}

int presets_parse(const char *text, size_t len, preset_set_t *out, char *err, size_t err_len)
{
  size_t pos = 0;
  int line = 0;
  preset_t *cur = NULL;

  memset(out, 0, sizeof(*out));
  if (err && err_len) err[0] = '\0';

  while (pos < len) {
    size_t start = pos, end, a, b;
    const char *eq;
    while (pos < len && text[pos] != '\n') pos++;
    end = pos;
    if (pos < len) pos++;   /* the newline */
    line++;

    if (end - start > PRESET_LINE_LEN) return fail(out, err, err_len, line, "line too long");
    a = start;
    b = end;
    while (a < b && is_space(text[a])) a++;
    while (b > a && is_space(text[b - 1])) b--;
    if (a == b || text[a] == '#') continue;

    if (text[a] == '[') {
      size_t n;
      int i;
      if (text[b - 1] != ']') return fail(out, err, err_len, line, "missing ]");
      n = b - a - 2;
      if (!token_ok(text + a + 1, n)) return fail(out, err, err_len, line, "bad preset name");
      if (n >= PRESET_NAME_LEN) return fail(out, err, err_len, line, "preset name too long");
      if (out->count >= PRESET_MAX) return fail(out, err, err_len, line, "too many presets");
      for (i = 0; i < out->count; i++)
        if (strlen(out->presets[i].name) == n && memcmp(out->presets[i].name, text + a + 1, n) == 0)
          return fail(out, err, err_len, line, "duplicate preset name");
      cur = &out->presets[out->count++];
      memcpy(cur->name, text + a + 1, n);
      cur->name[n] = '\0';
      continue;
    }

    eq = memchr(text + a, '=', b - a);
    if (!eq) return fail(out, err, err_len, line, "expected key=value");
    if (!cur) return fail(out, err, err_len, line, "key before the first [preset]");
    {
      size_t ka = a, kb = (size_t)(eq - text), va = kb + 1, vb = b;
      int i;
      while (kb > ka && is_space(text[kb - 1])) kb--;
      while (va < vb && is_space(text[va])) va++;
      if (!token_ok(text + ka, kb - ka)) return fail(out, err, err_len, line, "bad key");
      if (!token_ok(text + va, vb - va)) return fail(out, err, err_len, line, "bad value");
      if (kb - ka >= PRESET_KEY_LEN) return fail(out, err, err_len, line, "key too long");
      if (vb - va >= PRESET_VALUE_LEN) return fail(out, err, err_len, line, "value too long");
      for (i = 0; i < cur->count; i++)
        if (strlen(cur->kv[i].key) == kb - ka && memcmp(cur->kv[i].key, text + ka, kb - ka) == 0)
          return fail(out, err, err_len, line, "duplicate key in preset");
      if (cur->count >= PRESET_MAX_KEYS) return fail(out, err, err_len, line, "too many keys in preset");
      memcpy(cur->kv[cur->count].key, text + ka, kb - ka);
      cur->kv[cur->count].key[kb - ka] = '\0';
      memcpy(cur->kv[cur->count].value, text + va, vb - va);
      cur->kv[cur->count].value[vb - va] = '\0';
      cur->count++;
    }
  }
  if (out->count == 0) return fail(out, err, err_len, line ? line : 1, "no presets");
  return 0;
}

const char *preset_value(const preset_set_t *set, int index, const char *key)
{
  int i;
  if (index < 0 || index >= set->count) return NULL;
  for (i = 0; i < set->presets[index].count; i++)
    if (strcmp(set->presets[index].kv[i].key, key) == 0) return set->presets[index].kv[i].value;
  return NULL;
}

int presets_mention(const preset_set_t *set, const char *key)
{
  int p;
  for (p = 0; p < set->count; p++)
    if (preset_value(set, p, key)) return 1;
  return 0;
}

void preset_describe(const preset_set_t *set, int index, char *out, size_t out_len)
{
  static const char prefix[] = "pcsx_rearmed_";
  size_t used = 0;
  int i;
  if (!out_len) return;
  out[0] = '\0';
  if (index < 0 || index >= set->count || set->presets[index].count == 0) {
    snprintf(out, out_len, "(core defaults)");
    return;
  }
  for (i = 0; i < set->presets[index].count; i++) {
    const char *k = set->presets[index].kv[i].key;
    int n;
    if (strncmp(k, prefix, sizeof(prefix) - 1) == 0) k += sizeof(prefix) - 1;
    n = snprintf(out + used, out_len - used, "%s%s=%s", i ? " " : "", k, set->presets[index].kv[i].value);
    if (n < 0 || (size_t)n >= out_len - used) break;   /* truncated: stop here */
    used += (size_t)n;
  }
}
