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
    condition: '平日主動打電話或視像陪伴聊天 15 分鐘以上（專心聊天、不邊滑手機）',
    category: '平日遠距任務',
    hint: '可附通話時長截圖或小感想'
  },
  {
    id: 'task_love',
    name: '說愛你',
    points: 10,
    emoji: '💌',
    condition: '主動向女友說「我愛你」與表達心意（語音、電話或面對面更佳）',
    category: '平日遠距任務',
    hint: '記錄一下今天怎麼說的吧'
  },
  {
    id: 'task_life',
    name: '每日生活分享',
    points: 15,
    emoji: '📸',
    condition: '分享當天吃到的好東西、日常照片或生活趣事',
    category: '平日遠距任務',
    hint: '強烈建議附上今天拍的照片！'
  },
  {
    id: 'task_gym',
    name: '運動打卡',
    points: 20,
    emoji: '💪',
    condition: '完成健身或運動並互傳打卡照記錄',
    category: '平日遠距任務',
    hint: '上傳運動後自拍或健身紀錄照'
  },
  {
    id: 'task_weekend',
    name: '週末外出提案',
    points: 30,
    emoji: '🗺️',
    condition: '週四前提案週末 Staycation 附近值得一去的地方（景點、打卡位、好去處或特色小店）',
    category: '平日遠距任務',
    hint: '可貼上 Google Maps / IG / 小紅書連結與推薦理由'
  }
];

export const DEFAULT_VOUCHERS = [
  {
    id: 'v_delivery',
    name: '單次外賣代領券',
    cost: 40,
    emoji: '🛵',
    description: '週末 Staycation 期間由女友幫忙到房門領取外賣一次'
  },
  {
    id: 'v_massage',
    name: '肩頸按摩券',
    cost: 60,
    emoji: '💆',
    description: '洗完澡在床上放鬆時兌換，專屬肩頸放鬆按摩 15 分鐘'
  },
  {
    id: 'v_music',
    name: '專心聽歌免打擾券（15分鐘）',
    cost: 80,
    emoji: '🎧',
    description: '戴上耳機專心聽歌 15 分鐘，期間完全免打擾'
  },
  {
    id: 'v_movie',
    name: '電影話事權券',
    cost: 80,
    emoji: '🎬',
    description: '週末 Staycation 在酒店睇戲／動漫由男友全權決定片單一次'
  },
  {
    id: 'v_snack',
    name: '零食請客券',
    cost: 100,
    emoji: '🧋',
    description: '在附近便利店或飲品店任選一杯飲品或零食由女友請客一次'
  },
  {
    id: 'v_spoiled',
    name: '免計較撒嬌金牌',
    cost: 120,
    emoji: '👑',
    description: '小事鬥嘴時無條件使用，女友立刻消氣並給一個擁抱'
  }
];

export function createInitialState() {
  return {
    version: 2,
    dataVersion: 1,
    updatedAt: new Date().toISOString(),
    points: 0,
    totalEarned: 0,
    wishlistVoucherId: 'v_delivery',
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
