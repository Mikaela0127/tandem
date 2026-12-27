// Builds languages/zh-Hant.json from languages/zh-Hans.json: OpenCC (cn -> twp, Taiwan
// phrases), corner quotes, and the Taiwan terms below. Run after changing zh-Hans.json:
//   node scripts/make-zh-hant.js
// It overwrites zh-Hant.json, so fix wording here rather than in that file.
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const OpenCC = require(path.join(root, 'node_modules/opencc-js'));
const conv = OpenCC.Converter({ from: 'cn', to: 'twp' });
const src = JSON.parse(fs.readFileSync(path.join(root, 'languages/zh-Hans.json'), 'utf8'));
// Taiwan usage that OpenCC's phrase table leaves as mainland terms.
const TAIWAN = [
  ['會話', '工作階段'], ['安全儲存中', '安全儲存空間中'], ['從儲存中', '從儲存空間中'],
  ['賬', '帳'], ['充值', '儲值'], ['請求頭', '請求標頭'], ['搜索', '搜尋'],
  ['示例文本', '範例文字'], ['示例', '範例'], ['文本', '文字'], ['字符', '字元'],
  ['獲取', '取得'], ['後臺', '背景'], ['讀取回復', '讀取回應'], ['點贊', '按讚'], ['個贊', '個讚'], ['}} 贊', '}} 讚'],
  ['工具欄', '工具列'], ['鎖屏密碼', '螢幕鎖定密碼'], ['生物識別', '生物辨識'], ['介面地址', 'API 網址'],
  ['自定義', '自訂'], ['運營', '營運'], ['引用塊', '引文區塊'], ['崩潰', '閃退'],
  ['全域性', '全域'], ['質量', '品質'], ['平臺', '平台'], ['令牌', '權杖'],
  ['手機號', '手機號碼'], ['手機號碼碼', '手機號碼'],
  ['響應', '回應'], ['退出登入', '登出'], ['上釋出', '上發布'], ['釋出時間', '發布時間'], ['點選量', '點擊量'], ['}} 點選', '}} 點擊'], ['應用預設', '套用預設'],
  ['應用了', '套用了'], ['應用篩選', '套用篩選'],
  ['本應用', '本 App'], ['應用內', 'App 內'], ['應用裡', 'App 裡'], ['其他應用', '其他 App'],
  ['關閉應用', '關閉 App'], ['應用即將', 'App 即將'], ['覆蓋應用的', '覆蓋 App 的'], ['裝置、應用和', '裝置、App 和'],
];
const out = {};
for (const [k, v] of Object.entries(src)) {
  let t = conv(v).replace(/“/g, '「').replace(/”/g, '」').replace(/‘/g, '『').replace(/’/g, '』');
  for (const [from, to] of TAIWAN) t = t.split(from).join(to);
  // A space between "App" and the Chinese around it, as in the hand-written phrases.
  t = t.replace(/([\u4e00-\u9fff])App\b/g, '$1 App').replace(/\bApp(?=[\u4e00-\u9fff])/g, 'App ');
  out[k] = t;
}
fs.writeFileSync(path.join(root, 'languages/zh-Hant.json'), JSON.stringify(out, null, 2) + '\n');
