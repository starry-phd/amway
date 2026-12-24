# 介面模組

整個網站的樣子可以一款一款換。每一款是 `app/web/skins/` 裡的一個資料夾，在 `registry.ts` 登記後，選擇畫面和「介面設定」頁會自動列出來。使用者選的那款存在他的裝置（`echo_skin`），下次打開直接用。

選擇畫面什麼時候出現（`FirstChoice.tsx`）：第一次進首頁；或是**登記了新的一款之後，登入的會員下次打開網站，不管哪一頁都要重新選一次，不能跳過**。靠 `echo_skin_seen`（上次選的時候有哪幾款）判斷，加一款就會自動發生，不用另外設定。每台裝置各問一次；訪客不會被重問。

```
types.ts        約定：一款介面可以提供什麼（SkinParts、SkinModule、SkinInfo）
registry.ts     登記：有哪些款、預設哪一款
runtime.tsx     載入、切換、記住；part() 讓零件可以被換掉
cue.ts          事件：頁面說「按了讚」，由目前的介面決定要不要發聲、震動、噴愛心
kit/            每一款都能用的工具，新的一款先看這裡有什麼
  sound haptics burst tilt prefs   音效合成（含撥弦）、震動、噴發的粒子、傾斜、開關設定
  feel            手感：按下、滑動、播放中的共用接線，later() 等閒下來才做事
  gl areas        寫 WebGL 背景的小工具；目前在哪一區（首頁、排行榜…）
  dock featured gems   底部選單的項目、首頁精選清單、獎銜的寶石色
FirstChoice、Chooser、SkinPreview   選擇介面的畫面（左右滑，整頁不上下捲）
flat/           平面經典。什麼都沒換，就是每個零件的底
cosmos/         3D 星際（預設）
ink/            水墨丹青
```

## 新增一款

1. 建 `skins/<代碼>/Preview.tsx`：選擇畫面上的小預覽，放在 5:7 的框裡（矮的手機會再扁一點，上下會被裁掉一些），用 `cqw`、`cqh` 當單位。
2. 建 `skins/<代碼>/index.ts`，把這款的樣式檔 import 進來，然後：

   ```ts
   export default {
     parts: { TrackCard: PaperCard },              // 只寫想換的，其他自動用平面版
     paint: { light: '#fff8ec', dark: '#1d1710' }, // 載入前的底色
     mount() { /* 掛背景、接聲音 */ return () => { /* 全部收掉 */ }; }
   } satisfies SkinModule;
   ```
3. 在 `registry.ts` 加一筆。`options` 寫這款用得到哪些設定（音效、震動、省電模式）。
4. `npx tsc --noEmit && node --import tsx --test tests/skins.test.ts`

要改預設，改 `registry.ts` 的 `DEFAULT_SKIN`，再把 `public/boot.js` 裡第一次來的底色一起換掉（測試會檢查兩邊一致）。

## 規則

- **樣式一定要寫在 `[data-skin=<代碼>]` 底下，或只用自己的類別名稱**。換成別款後，載入過的樣式檔還留在頁面上。動畫名稱也不能和別人重複。
- 顏色改 `--brand` 以外的色名就好（`--surface`、`--ink`、`--line`…），24 種主題色和深淺色會自動正確。
- 共用元件有固定的類別可以掛樣式：`ui-btn`、`ui-btn-primary`、`ui-icon-btn`、`ui-chip`、`ui-tabs`、`ui-input`、`ui-switch`、`ui-sheet`、`ui-toast`、`card`、`track-grid`、`track-hero`、`mini-player`、`play-orb`、`battery-hero`。平面版沒有用到它們，改了不會影響別款。
- 零件只管畫面。資料、權限、扣電池都在 `features/`，例如召喚繁星的規則在 `features/lucky/summon.ts`，每一款共用。
- 要讓新的地方也能換：在 `types.ts` 的 `SkinParts` 加一行，原本的元件改成 `export const X = part('X', 原本的元件)`。
- **字型只收用得到的字**，而且要是可以自由散布的授權（授權檔放在一起）。
- 大型套件（例如 three.js）要用 `lazy()`，用到才下載。
- 遵守 `prefers-reduced-motion`；沒有人操作、分頁在背景、被視窗蓋住時，動畫要放慢或停下。
- 絕對不要把播放錄音的 `<audio>` 接進 WebAudio：手機鎖定畫面會停止播放。

## 3D 星際怎麼做的

- `stage/`：背景的銀河，自己寫的 WebGL，十幾 KB。每一頁有自己的天體，換頁時曲速飛過去。跑不動會先降解析度，再拿掉水晶；25 秒沒人碰放慢，90 秒停下。
- `cosmos.css`：材質與厚度。`--edge` 是東西的側面。
- `three/`：召喚抽卡、獎章館、皇冠。獎章是把原本的圖沿邊緣長出厚度，新增獎章圖不用另外建模。
- 裝置不支援 WebGL，或使用者要求減少動態效果時，召喚會改用平面版。

## 水墨丹青怎麼做的

- 沒有任何圖檔：山水、花木、龍、印章、筆刷邊緣都是程式畫的。`paint/brush.ts` 是毛筆引擎（`stroke` 一筆、`wash` 一團墨、`leaf` 一片葉），其他都用它畫。
- `masks.ts`：開場時畫好按鈕的筆觸、印章的缺角、撕開的紙邊，掛成 `--sweep`、`--chip`、`--torn` 這些變數，`ink.css` 拿來當遮罩。
- `stage/`：背景。`shaders.ts` 是宣紙、遠山和墨在水裡暈開；`life.ts` 是會動的鶴、魚、花瓣、小船。每一頁有自己的景，25 秒沒人碰放慢，90 秒停下，跑不動會降解析度。
- `veil.ts` 是潑墨換頁；`summon/` 是畫龍點睛（`dragon.ts` 畫龍，`scene.ts` 管飛行，`SummonShow.tsx` 管順序）；`album/` 是印譜。
- `fonts/`：毛筆字與楷書，只收網站用得到的字。**改了介面文字以後**執行 `python3 scripts/ink-fonts.py`（用法寫在檔案開頭），沒收到的字會自動用手機內建字型，不會變成空格。
