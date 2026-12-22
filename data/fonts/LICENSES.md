# 點陣字型來源與授權

這個資料夾的 JSON 都由 `tools/build_fonts.py` 產生，是下列字型點陣化後的子集。實車使用的字型不明，這裡選的是外觀接近、授權開放的替代品。

| 檔案 | 用途 | 來源 | 授權 |
|---|---|---|---|
| `zh16`、`uni16` | 16 點中文、8×16 細體英數 | [GNU Unifont 16.0.02](https://unifoundry.com/unifont/) | SIL OFL 1.1（與 GPLv2+ 附字型例外雙授權，此處採 OFL） |
| `vga16` | 8×16 英文 | UNI-VGA，Copyright © 2000 Dmitry Bolkhovityanov，取自 Debian console-setup | MIT 式授權，全文如下 |
| `zh24` | 24 點中文 | [Noto Sans TC](https://fonts.google.com/noto/specimen/Noto+Sans+TC) Medium，Copyright © 2014–2021 Adobe，保留字型名稱「Source」 | SIL OFL 1.1 |
| `en24` | 12×24 英文 | Liberation Mono Bold，Copyright © 2012 Red Hat, Inc.，保留字型名稱「Liberation」 | SIL OFL 1.1 |
| `slot`、`slotn`、`sans14`、`sans10`、`car1`、`car2`、`car8` | 比例英文、車廂號 | Liberation Sans，同上 | SIL OFL 1.1 |
| `ming24` | 太魯閣號單列大字，中文 | [Noto Serif TC](https://fonts.google.com/noto/specimen/Noto+Serif+TC) SemiBold，Copyright © 2017–2022 Adobe，保留字型名稱「Source」 | SIL OFL 1.1 |
| `mingen24` | 太魯閣號單列大字，英數 | Liberation Serif Bold，同 Liberation Mono | SIL OFL 1.1 |
| `mini` | 太魯閣號 8 點英文 | [oled-font-5x7](https://www.npmjs.com/package/oled-font-5x7)，Copyright © 2014 Suz Hinton，波浪號為自繪 | MIT，全文如下 |
| `carpp` | PP 自強車廂號 | DejaVu Sans，同下 | 同下 |
| `clock` | EMU900 時鐘 | [DejaVu Sans](https://dejavu-fonts.github.io/) | Bitstream Vera 授權，DejaVu 修改部分為公有領域 |

SIL OFL 1.1 全文：<https://openfontlicense.org/open-font-license-official-text/>。採 OFL 的檔案若再修改散布，須沿用 OFL，並且不得使用上列保留字型名稱。

## UNI-VGA 授權

> Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:
>
> The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.
>
> THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE XFREE86 PROJECT BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
>
> Except as contained in this notice, the name of Dmitry Bolkhovityanov shall not be used in advertising or otherwise to promote the sale, use or other dealings in this Software without prior written authorization from the Dmitry Bolkhovityanov.

## oled-font-5x7 授權（MIT）

> Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:
>
> The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.
>
> THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
