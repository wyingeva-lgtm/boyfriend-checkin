export const LEVELS = [
  { level: 1, title: '遠距小萌新', minPoints: 0, icon: '🌱' },
  { level: 2, title: '貼心暖男', minPoints: 60, icon: '☕' },
  { level: 3, title: '自律模範男友', minPoints: 150, icon: '💪' },
  { level: 4, title: '滿分神隊友', minPoints: 280, icon: '🌟' },
  { level: 5, title: '傳說級寵妻達人', minPoints: 450, icon: '👑' }
];

export const DEFAULT_TASKS = [
  {
    id: 'task_call',
    name: '主動來電 / 視像陪伴',
    points: 25,
    emoji: '📞',
    condition: '主動打電話或視像聊 15 分鐘以上（專心聊天、不邊滑手機）',
    category: '平日遠距任務',
    hint: '可附通話時長截圖或小感想'
  },
  {
    id: 'task_love',
    name: '說愛你',
    points: 10,
    emoji: '💗',
    condition: '主動說一聲「我愛你」（語音、電話或面對面更佳）',
    category: '平日遠距任務',
    hint: '記錄一下今天怎麼說的吧'
  },
  {
    id: 'task_life',
    name: '每日生活分享',
    points: 15,
    emoji: '📸',
    condition: '傳一張當天吃到的好東西或遇到的趣事照片',
    category: '平日遠距任務',
    hint: '強烈建議附上今天拍的照片！'
  },
  {
    id: 'task_gym',
    name: '運動打卡 / 自律',
    points: 20,
    emoji: '🏋️',
    condition: '各自去 Gym 或做運動後互傳打卡照',
    category: '平日遠距任務',
    hint: '上傳運動後自拍或健身紀錄照'
  },
  {
    id: 'task_weekend',
    name: '週末外出提案',
    points: 30,
    emoji: '🗺️',
    condition: '週四前主動找出這週 Staycation 附近值得一去的地方（如景點、打卡位、好去處或特色小店）',
    category: '平日遠距任務',
    hint: '可貼上 Google Maps / IG / 小紅書連結與推薦理由'
  }
];

export const DEFAULT_VOUCHERS = [
  {
    id: 'voucher_delivery',
    name: '單次外賣代領券',
    cost: 40,
    emoji: '🛍️',
    description: '由女友負責到房門口取外賣一次'
  },
  {
    id: 'voucher_massage',
    name: '肩頸 / 背部按摩 15 分鐘券',
    cost: 60,
    emoji: '💆',
    description: '洗完澡在床上放鬆時兌換'
  },
  {
    id: 'voucher_music',
    name: '專心聽歌免打擾券',
    cost: 80,
    emoji: '🎧',
    description: '戴上耳機專心聽歌 15 分鐘，期間不打擾'
  },
  {
    id: 'voucher_movie',
    name: '今晚電影 / 動漫話事權券',
    cost: 80,
    emoji: '🎬',
    description: '今晚在酒店看什麼，完全由他決定'
  },
  {
    id: 'voucher_drink',
    name: '指定飲料 / 零食請客券',
    cost: 100,
    emoji: '🧋',
    description: '在附近便利店或飲品店任選一杯飲品 / 零食'
  },
  {
    id: 'voucher_hug',
    name: '免計較一次 / 撒嬌免死金牌',
    cost: 120,
    emoji: '🛡️',
    description: '小事鬥嘴時使用，女友立刻消氣並給一個擁抱'
  }
];

export function createInitialState() {
  return {
    version: 1,
    updatedAt: new Date().toISOString(),
    points: 0,
    totalEarned: 0,
    wishlistVoucherId: 'voucher_massage',
    settings: {
      requireApproval: true,
      gfPin: '',
      bfName: '男朋友',
      gfName: '女朋友'
    },
    tasks: structuredClone(DEFAULT_TASKS),
    vouchers: structuredClone(DEFAULT_VOUCHERS),
    checkins: [],
    ownedVouchers: []
  };
}
