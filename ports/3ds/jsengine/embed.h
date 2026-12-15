/* The JS sources embedded in jsbench (#359); embed.c is generated. */
#ifndef FF7_3DS_EMBED_H
#define FF7_3DS_EMBED_H
#include <stddef.h>
typedef struct { const char *name; const char *text; size_t len; } embed_module_t;
extern const embed_module_t EMBED_MODULES[];
extern const int EMBED_MODULE_COUNT;
extern const char EMBED_ENTRY[];
extern const int EMBED_FIXTURE_FILES;
extern const unsigned long EMBED_SOURCE_BYTES;
#endif
