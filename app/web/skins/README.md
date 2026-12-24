# 介面模組

整個網站的樣子可以一款一款換。每一款是 `app/web/skins/` 裡的一個資料夾，在 `registry.ts` 登記後，選擇畫面和「介面設定」頁會自動列出來。使用者選的那款存在他的裝置（`echo_skin`），下次打開直接用。選「隨機」時存的是 `random`，每次打開輪到下一款（`core/shuffle.ts`，輪過的記在 `echo_skin_turns`），新登記的款會自動加入。

選擇畫面什麼時候出現（`FirstChoice.tsx`）：這台裝置還沒選過（不管從哪個網址進來，分享網址也一樣）；或是**登記了新的一款之後，登入的會員下次打開網站，不管哪一頁都要重新選一次，不能跳過**。靠 `echo_skin_seen`（上次選的時候有哪幾款）判斷，加一款就會自動發生，不用另外設定。每台裝置各問一次；訪客不會被重問。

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
  （下面這些把「會動的部分」都做好了，新的一款只要負責長相，見「用共用工具做一款」）
  shell card stand hall show     外框、錄音卡、頒獎台、獎章館、召喚的流程
  stage veil mount               背景的畫布與省電、換頁時蓋住畫面的那一層、接聲音震動
  swipe appear art               左右撥、第一次捲到才進場、畫圖用的小工具
  fonts/                         圓體、粗宋、仿宋。用 scripts/skin-fonts.py 產生
FirstChoice、Chooser、SkinPreview、Dice   選擇介面的畫面（左右滑，整頁不上下捲；每次順序隨機）、「隨機」的骰子。選擇畫面和「介面設定」的最後一張都固定是 App 作者資訊，共用 SkinPreview 的 AUTHOR_CARD，它不是一款介面
cosmos/         3D 星際（預設）
ink/            水墨丹青
theatre/ neon/ vinyl/ clay/ paper/   金色劇院、霓虹夜市、黑膠時光、黏土樂園、紙雕天燈
simple/         至尊簡約（給長輩和喜歡單純畫面的人）
```

## 新增一款

1. 建 `skins/<代碼>/Preview.tsx`：選擇畫面上的小預覽，放在 5:7 的框裡（矮的手機會再扁一點，上下會被裁掉一些），用 `cqw`、`cqh` 當單位。
2. 建 `skins/<代碼>/index.ts`，把這款的樣式檔 import 進來，然後：

   ```ts
   export default {
     parts: { Frame, HomeLead, TrackCard, Artwork, Lucky, RankBadge, Podium, CrownArt, BatteryArt }, // 九個都要做，少一個型別檢查就不會過
     dark: false,                                  // 沒自己選過深淺色的人，先用淺色
     paint: { light: '#fff8ec', dark: '#1d1710' }, // 載入前的底色
     mount() { /* 掛背景、接聲音 */ return () => { /* 全部收掉 */ }; },
     welcome() { /* 剛選這一款時的歡迎 */ },
     aroundNav(navigate, path, options) { /* 換頁動畫 */ navigate(path, options); }
   } satisfies SkinModule;
   ```
3. 在 `registry.ts` 加一筆。
4. `npx tsc --noEmit && node --import tsx --test tests/skins.test.ts`

### 用共用工具做一款

照著 `theatre/` 做最快，每個檔案都不長：

| 檔案 | 內容 | 用到的共用工具 |
| --- | --- | --- |
| `index.ts` | 把零件接起來，按讚、評分、領獎時噴什麼 | `mountSkin`、`createVeil`、`burst` |
| `<代碼>.css` | 顏色、字型、按鈕、卡片、首頁主角、換頁 | 共用元件的類別 |
| `Frame.tsx` | 底部選單 | `createFrame` |
| `scene.ts` | 整頁的背景，會跟著手指、捲動、播放中變化 | `createStage` |
| `parts.tsx` | 首頁主角、錄音卡、封面、頒獎台、皇冠、電池 | `useSwipe`、`useCard`、`createStand` |
| `hall.tsx` | 獎章館的擺設 | `createHall` |
| `summon/Show.tsx` | 召喚繁星的玩法，用到才下載 | `useShow`、`ShowRoom`、`lazySummon` |
| `sounds.ts` | 所有聲音，都是程式合成的 | `reactor`、`tone`、`wind`、`sample` |

召喚的玩法不管多花俏，都要「點一下也能完成」、鍵盤也能操作，等太久會自動往下走。

要改預設，改 `registry.ts` 的 `DEFAULT_SKIN`，再把 `public/boot.js` 裡第一次來的底色一起換掉（測試會檢查兩邊一致）。

## 規則

- **樣式一定要寫在 `[data-skin=<代碼>]` 底下，或只用自己的類別名稱**。換成別款後，載入過的樣式檔還留在頁面上。動畫名稱也不能和別人重複。
- 顏色改 `--brand` 以外的色名就好（`--surface`、`--ink`、`--line`…），24 種主題色和深淺色會自動正確。
- **沒有上方工具列，手機和電腦都一樣**（擁有者 2026-12-24 指定永遠移除，把空間讓給內容）。外框只給底部選單，包在 `shell/Layout.tsx` 裡，高度寫在 `--bar`。底部選單上沒有的頁面和功能全部放在「我的」（`features/me/Me.tsx`），新增頁面時要在那裡加一列。
- 共用元件有固定的類別可以掛樣式：`ui-btn`、`ui-btn-primary`、`ui-icon-btn`、`ui-chip`、`ui-tabs`、`ui-input`、`ui-switch`、`ui-sheet`、`ui-toast`、`card`、`track-grid`、`track-hero`、`mini-player`、`mini-tag`、`play-orb`、`battery-hero`。
- **播放列往下滑會自動收起來**（擁有者 2026-12-24 指定）：躲到底部選單後面，只留進度線和小標籤（講師照片、暫停）。位置由 `player/MiniPlayer.tsx` 量底部選單得到，所以選單一定要是 `nav[aria-label=底部選單]`，裡面第一個 `div` 是按鈕那一排；選單上緣有山坡、筆刷這類突出的東西，用 `--rise` 寫高出多少。
- 零件只管畫面。資料、權限、扣電池都在 `features/`，例如召喚繁星的規則在 `features/lucky/summon.ts`，每一款共用。
- 要讓新的地方也能換：在 `types.ts` 的 `SkinParts` 加一行，頁面用 `export const X = part('X')` 放位置，每一款都做一份。
- 沒有「什麼都沒換」的底可以退回。某一款下載失敗會先用別款頂著；全部失敗會自動重試，最後請使用者重新整理（`runtime.tsx` 的 `startSkin`、`main.tsx`）。
- **字型只收用得到的字**，而且要是可以自由散布的授權（授權檔放在一起）。
- 大型套件（例如 three.js）要用 `lazy()`，用到才下載。
- 遵守 `prefers-reduced-motion`；沒有人操作、分頁在背景、被視窗蓋住時，動畫要放慢或停下。
- 絕對不要把播放錄音的 `<audio>` 接進 WebAudio：手機鎖定畫面會停止播放。

## 3D 星際怎麼做的

- `stage/`：背景的銀河，自己寫的 WebGL，十幾 KB。每一頁有自己的天體，換頁時曲速飛過去。跑不動會先降解析度，再拿掉水晶；25 秒沒人碰放慢，90 秒停下。
- `cosmos.css`：材質與厚度。`--edge` 是東西的側面。
- `three/`：召喚抽卡、獎章館、皇冠。獎章是把原本的圖沿邊緣長出厚度，新增獎章圖不用另外建模。
- 裝置不支援 WebGL，或使用者要求減少動態效果時，召喚會改用簡單版（`features/lucky/SimpleSummon.tsx`，每一款共用）。

## 五款用共用工具做的

- **金色劇院**：兩盞聚光燈照向手指碰的地方，光裡才看得到灰塵。布幔的形狀是 `art.tsx` 的 `swag()` 畫的，只畫明暗，布的顏色跟著主題色。召喚：拉金繩 → 倒數 → 布幕拉開 → 拆信封。
- **霓虹夜市**：背景是一整條接得起來的夜市街，換頁就是沿著街往前走；地面倒影是把同一張街景倒過來，一條一條左右晃。燈管都用 `art.tsx` 的 `Tube`（疊四層線，不用模糊濾鏡）。召喚是真的能玩的夾娃娃機：`summon/claw.ts` 管爪子的加速、搖晃和夾放，一定夾得到，放著 12 秒會自己夾。
- **黑膠時光**：首頁是一台會動的音響，`spin.ts` 管唱片慢慢轉起來、停下和手指搓盤（直直一撥是換片，來回或畫圓是搓）；木紋是 `art.tsx` 的 `wood()` 開場畫一次掛成 `--wood`。音量表的指針只是動畫，不接錄音的聲音。召喚：投幣 → 霓虹管亮起 → 選一張唱片 → 唱針落下 → 揭曉，獎銜高的是金唱片。
- **黏土樂園**：`clay.ts` 是黏土窯，把平面形狀算出圓邊、指紋和光影，每樣東西只燒一次，沒燒過的排隊一次燒一塊。`masks.ts` 把厚片邊緣和表面紋路掛成 `--cl-slab`、`--cl-pill`、`--cl-skin`，蓋在任何顏色上就變黏土。`balls.ts` 是球的物理，電池罐和扭蛋機共用。召喚：轉旋鈕 → 扭蛋滾出來 → 打開。
- **紙雕天燈**：四層山是四張紙，捲動和手指滑動時會前後錯開；點哪裡就從哪裡放一盞天燈。天燈、山、雲、花邊的紙型都由 `art.tsx` 的 `cutPaper()` 畫一次，掛成變數當遮罩；剪角用 `corner-shape`，不支援的瀏覽器會變成圓角。召喚：選心願 → 按住烤暖 → 放手飛過雲層 → 打開立體卡片。

## 至尊簡約怎麼做的

擁有者 2026-12-24 指定：給年紀比較大的人用，單純、簡約、配色少、大字，不花俏，但互動的動畫和音效保留。以後改這一款，都要守住這幾條（`tests/skins.test.ts` 會檢查字級和對比）：

- **顏色只有黑、白、灰和一個重點色**（跟著主題色；預設是朱紅，因為年紀大的人分辨藍綠色比較吃力）。不用漸層、陰影、背景圖。
- **字比其他款大兩成**（根字級 19px），使用者選的字級再往上乘。**放大的只有字**：間距、按鈕的框、圖示用 `var(--spacing)` 算，不跟著變大，畫面才不會被撐滿。新的尺寸不要直接寫 rem。
- **首頁第一眼就要看到「播放」**：照片是完整的正方形（不裁切，臉要完整），標題自己一整行、不用「…」省略。改版面後用 393×820、字級 120% 看一次，這是擁有者手機的條件。
- **按鈕要寫字**，不能只有圖示。清單上只留標題、講師、時間和「播放」；按讚、心得點進去才有。
- **會動的只有「一條線」**：進度、選單上緣、換頁、照片外框、召喚的圓，都是它。噴出來的東西只用重點色、數量少。
- 聲音是一台琴，音高都在 260 到 1100 Hz 附近，太高的聲音長輩聽不到。

## 水墨丹青怎麼做的

- 沒有任何圖檔：山水、花木、龍、印章、筆刷邊緣都是程式畫的。`kit/brush.ts` 是毛筆引擎（`stroke` 一筆、`wash` 一團墨、`leaf` 一片葉），其他都用它畫。
- `masks.ts`：開場時畫好按鈕的筆觸、印章的缺角、撕開的紙邊，掛成 `--sweep`、`--chip`、`--torn` 這些變數，`ink.css` 拿來當遮罩。
- `stage/`：背景。`shaders.ts` 是宣紙、遠山和墨在水裡暈開；`life.ts` 是會動的鶴、魚、花瓣、小船。每一頁有自己的景，25 秒沒人碰放慢，90 秒停下，跑不動會降解析度。
- `veil.ts` 是潑墨換頁；`summon/` 是畫龍點睛（`dragon.ts` 畫龍，`scene.ts` 管飛行，`SummonShow.tsx` 管順序）；`album/` 是印譜。
- `fonts/`：毛筆字與楷書，只收網站用得到的字。**改了介面文字以後**執行 `python3 scripts/ink-fonts.py`（用法寫在檔案開頭），沒收到的字會自動用手機內建字型，不會變成空格。
