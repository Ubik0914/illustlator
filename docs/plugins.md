# フィルタープラグイン

フィルターを JSON ファイル 1 つで足せる。「編集」メニューの「プラグイン...」から
入れると、同じメニューに並ぶ。

CLIP STUDIO のプラグインとの互換は目指していない（SDK と公開されていない仕様に
依存するため）。独自の決まりとして用意している。

## 実行のしかた

処理は **Web Worker** の中で動かす。

```text
本体 ──画素の写し──→ worker（プラグインの処理）
     ←──画素・進み具合──
```

worker からは画面も、開いている絵そのものも、保存したものも触れない。
渡すのは画素の**写し**なので、途中で失敗しても元の絵は壊れない。
止めたいときは worker ごと終わらせるので、無限に回り続ける処理でも確実に止まる。

WebAssembly や Python ではなく JavaScript にしたのは、このアプリがブラウザで
動くため。追加の実行環境を入れずに済み、配るのもファイル 1 つで足りる。
重い処理を書きたいときは、プラグインの中から WebAssembly を読み込める。

### できないこと（取り上げているもの）

worker の中では、動かす前に次を取り上げている。

```text
fetch / XMLHttpRequest / WebSocket / EventSource / importScripts / indexedDB / caches
```

うっかり通信するプラグインを止めるためのもので、**隠して呼ぶ道をすべて塞げる
わけではない**。これは安全な檻ではない。**中身を確かめたプラグインだけを入れること。**

### 止まる条件

| | |
| --- | --- |
| 時間 | 20 秒を過ぎたら止める |
| 中止 | 「中止」を押すと worker ごと終わらせる |
| 画素の数 | 返ってきた数が渡した数と違えば断る |
| 処理の大きさ | 512KB を超えるものは読み込まない |

## ファイルの書き方

```json
{
  "format": "abrpaint-plugin",
  "version": 1,
  "id": "outline",
  "name": "ふちどり",
  "description": "描かれているところの外側を囲みます",
  "author": "だれか",
  "pluginVersion": "1.0.0",
  "parameters": [
    { "key": "thickness", "label": "太さ", "type": "number", "min": 1, "max": 40, "step": 1, "default": 4, "unit": "px" },
    { "key": "color", "label": "色", "type": "color", "default": "#000000" }
  ],
  "source": "registerFilter(({ data, width, height, params, progress }) => { /* ... */ });"
}
```

| 項目 | 内容 |
| --- | --- |
| `format` | `"abrpaint-plugin"` 固定 |
| `version` | `1` 固定（この決まり書きの版） |
| `id` | 英小文字・数字・ハイフンで 64 文字まで。同じ id を入れると入れ替わる |
| `name` | メニューに出す名前 |
| `description` / `author` / `pluginVersion` | 省いてよい |
| `parameters` | 設定項目。省くと設定なしで動く |
| `source` | 動かす処理 |

### 設定項目

| `type` | 書くもの | 画面 |
| --- | --- | --- |
| `number` | `min` `max` `step` `default` `unit` | スライダー |
| `boolean` | `default` | チェックボックス |
| `color` | `default`（`#rrggbb`） | 色の選択 |
| `select` | `options` `default` | 選択肢 |

`options` は `["a", "b"]` とも `[{ "value": "a", "label": "エー" }]` とも書ける。
`label` を省くと `key` をそのまま出す。範囲の外の値や型の合わない値は、
プラグインへ渡す前に本体が既定値へ戻すので、プラグイン側で確かめ直さなくてよい。

### 処理の書き方

`registerFilter` に関数を 1 つ渡す。

```js
registerFilter(({ data, width, height, params, progress }) => {
  // data: Uint8ClampedArray（RGBA が横一列に並んだもの）
  // params: マニフェストの key で引ける値
  // progress(0〜1): 進み具合を伝える。長くかかる処理では呼ぶ
  const out = new Uint8ClampedArray(data);
  for (let i = 0; i < out.length; i += 4) {
    out[i] = 255 - out[i];
    out[i + 1] = 255 - out[i + 1];
    out[i + 2] = 255 - out[i + 2];
  }
  return out;
});
```

- 返り値は `Uint8ClampedArray`。返さなければ `data` を直接書き換えたものとして扱う
- 渡した数と違う長さを返すと断られる
- `progress` は 100 段より細かくは送られない（送りすぎると本体が描き直しに追われるため）

## 見本

同梱の「ふちどり」がそのまま見本になっている。「プラグイン...」の
「見本を書き出す」で `outline.plugin.json` として保存できる。中を書き換えて
`id` を変えれば、自分のプラグインとして入れられる。

同梱ぶんも、外から足すものとまったく同じ検査と同じ worker を通っている。
本体側のフィルター（`src/engine/filters.ts`）を呼んではいない。特別扱いにすると
「外から足せる」ことの証しにならないため。

## かかる相手

いま選んでいるレイヤー 1 枚。フォルダー・補正レイヤー・テキストレイヤーには
かけられない（テキストは「ラスタライズ」してから）。不透明度ロック中は、
透明だったところへにじまないように戻す。

かけたあとは元に戻す（Ctrl+Z）で戻せる。設定を変えて「かけ直す」を押すと、
毎回**元の絵から**やり直すので、重ねがけにならない。
