/*
 * Core option presets for the 3DS spike app (#357).
 *
 * A preset is a named list of libretro core option values (key=value). The
 * app answers the core's option queries from the active preset, so one device
 * run can compare several settings. Presets come from a text file on the SD
 * card, or from the built-in list when there is no file.
 *
 * File format (plain text, one item per line):
 *   # comment
 *   [preset-name]
 *   pcsx_rearmed_some_option=value
 * Blank lines are ignored. Keys before the first [name] are an error. An
 * empty preset ([name] with no keys) means "the core's defaults".
 *
 * Pure C: no libctru, no file I/O, so it is unit-tested on the build host.
 * Generic libretro plumbing, not FF7 knowledge. Original project code,
 * GPL-2.0-or-later.
 */
#ifndef FF7_3DS_PRESETS_H
#define FF7_3DS_PRESETS_H

#include <stddef.h>

#define PRESET_MAX        16
#define PRESET_MAX_KEYS   16
#define PRESET_NAME_LEN   24
#define PRESET_KEY_LEN    48
#define PRESET_VALUE_LEN  24
#define PRESET_LINE_LEN   120   /* longest accepted line, without the newline */

typedef struct {
  char key[PRESET_KEY_LEN];
  char value[PRESET_VALUE_LEN];
} preset_kv_t;

typedef struct {
  char name[PRESET_NAME_LEN];
  int count;
  preset_kv_t kv[PRESET_MAX_KEYS];
} preset_t;

typedef struct {
  int count;
  preset_t presets[PRESET_MAX];
} preset_set_t;

/* The built-in file text (same format), used when the SD card has no file. */
extern const char PRESETS_BUILTIN[];

/* Parses `text` (`len` bytes) into `out`. Returns 0 on success. On error
 * returns the 1-based line number and writes a short reason to `err`; `out`
 * is then empty (count 0). */
int presets_parse(const char *text, size_t len, preset_set_t *out, char *err, size_t err_len);

/* The value of `key` in preset `index`, or NULL if the preset doesn't set it
 * or the index is out of range. */
const char *preset_value(const preset_set_t *set, int index, const char *key);

/* True if any preset in the set names `key`. */
int presets_mention(const preset_set_t *set, const char *key);

/* Writes "k=v k=v" (keys with the "pcsx_rearmed_" prefix removed) for
 * preset `index` into `out`; "(core defaults)" when it has no keys. */
void preset_describe(const preset_set_t *set, int index, char *out, size_t out_len);

#endif
