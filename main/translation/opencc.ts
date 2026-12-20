// Simplified -> Traditional Chinese for engines that only return Simplified (ML Kit
// has a single 'zh'). OpenCC's 'tw' target: Traditional characters with Taiwan variants
// (裡, 著, 臺), but no phrase table. 'twp' would also rewrite vocabulary, and its table
// is written for computing terms: 文件 -> 檔案, 窗口 -> 視窗, 程序 -> 程式. In fiction
// those are a sheaf of papers, a ticket window and a procedure, and the conversion runs
// on the finished Chinese with no context to tell them apart.
//
// The converter and its dictionaries are loaded on first use, not at startup: readers
// who never pick on-device zh-Hant should not pay for the dictionary in memory.
// 'opencc-js/cn2t' resolves through the package's "exports" to dist/umd/cn2t.js under
// the 'require' condition (Metro with package exports on, and Jest in Node alike);
// that file is CommonJS (dist/umd/package.json sets "type": "commonjs").

import type { ConverterFunction, ConverterOptions } from 'opencc-js/core';

type Cn2t = { Converter: (options: ConverterOptions) => ConverterFunction };

let convert: ConverterFunction | null = null;

function converter(): ConverterFunction {
  if (!convert) {
    const opencc = require('opencc-js/cn2t') as Cn2t;
    convert = opencc.Converter({ from: 'cn', to: 'tw' });
  }
  return convert;
}

export function toTraditional(text: string): string {
  const s = String(text ?? '');
  return s ? converter()(s) : s;
}
