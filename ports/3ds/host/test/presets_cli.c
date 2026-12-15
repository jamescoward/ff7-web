/* Host-side driver for presets.test.mjs (#357): parses stdin (or the built-in
 * text with --builtin) and prints the result in a fixed text form. */
#include <stdio.h>
#include <string.h>

#include "../presets.h"

int main(int argc, char **argv)
{
  static char buf[1 << 16];
  static preset_set_t set;
  char err[64], desc[256];
  size_t len;
  int rc, p, i;

  if (argc > 1 && strcmp(argv[1], "--builtin") == 0) {
    len = strlen(PRESETS_BUILTIN);
    memcpy(buf, PRESETS_BUILTIN, len);
  } else {
    len = fread(buf, 1, sizeof(buf), stdin);
  }
  rc = presets_parse(buf, len, &set, err, sizeof(err));
  if (rc) {
    printf("error line %d: %s\ncount %d\n", rc, err, set.count);
    return 1;
  }
  for (p = 0; p < set.count; p++) {
    printf("[%s]\n", set.presets[p].name);
    for (i = 0; i < set.presets[p].count; i++)
      printf("%s=%s\n", set.presets[p].kv[i].key, set.presets[p].kv[i].value);
    preset_describe(&set, p, desc, sizeof(desc));
    printf("describe: %s\n", desc);
  }
  if (argc > 2 && strcmp(argv[1], "--lookup") == 0) {
    const char *v = preset_value(&set, 0, argv[2]);
    printf("lookup0 %s: %s\nmention: %d\nout of range: %s\n", argv[2], v ? v : "(null)",
           presets_mention(&set, argv[2]), preset_value(&set, 99, argv[2]) ? "set" : "(null)");
  }
  return 0;
}
