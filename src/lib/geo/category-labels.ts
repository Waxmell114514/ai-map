/** Human-friendly (zh) labels + emoji for normalized categories / common cuisines. */
export const CATEGORY_LABELS: Record<string, { label: string; emoji: string }> = {
  restaurant: { label: '餐厅', emoji: '🍽️' },
  fast_food: { label: '快餐', emoji: '🍔' },
  cafe: { label: '咖啡馆', emoji: '☕' },
  bar: { label: '酒吧', emoji: '🍺' },
  dessert: { label: '甜品', emoji: '🍦' },
  museum: { label: '博物馆', emoji: '🏛️' },
  attraction: { label: '景点', emoji: '📸' },
  park: { label: '公园', emoji: '🌳' },
  shopping: { label: '购物', emoji: '🛍️' },
  convenience: { label: '便利店', emoji: '🏪' },
  transit_station: { label: '车站', emoji: '🚉' },
  hotel: { label: '住宿', emoji: '🏨' },
  area: { label: '区域', emoji: '📍' },
};

export const CUISINE_LABELS: Record<string, string> = {
  ramen: '拉面',
  sushi: '寿司',
  japanese: '日料',
  chinese: '中餐',
  korean: '韩餐',
  italian: '意餐',
  french: '法餐',
  pizza: '披萨',
  burger: '汉堡',
  coffee_shop: '咖啡',
  udon: '乌冬',
  soba: '荞麦面',
  tempura: '天妇罗',
  yakitori: '烤鸡串',
  izakaya: '居酒屋',
  curry: '咖喱',
  indian: '印度菜',
  thai: '泰餐',
  vietnamese: '越南菜',
  noodle: '面食',
  seafood: '海鲜',
  steak_house: '牛排',
  bakery: '烘焙',
  cake: '蛋糕',
};

export function categoryLabel(category: string): { label: string; emoji: string } {
  return CATEGORY_LABELS[category] ?? { label: category.replace(/_/g, ' '), emoji: '📍' };
}

export function cuisineLabel(cuisine: string): string {
  return CUISINE_LABELS[cuisine] ?? cuisine.replace(/_/g, ' ');
}
