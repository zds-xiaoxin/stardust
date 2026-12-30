import type { LookColor, LookShape } from "../components/workdesk/assistantLooks";

/** The avatar picker's words, as [Chinese, English]. */
type Pair = readonly [zh: string, en: string];

export const lookCopy = {
  change: ["换头像", "Change avatar"],
  shape: ["外形", "Shape"],
  color: ["颜色", "Colour"],
  reset: ["恢复默认", "Reset to default"],
} as const satisfies Record<string, Pair>;

export const lookShapeNames: Record<LookShape, Pair> = {
  crown: ["皇冠", "Crown"],
  launch: ["火箭", "Rocket"],
  page: ["纸页", "Page"],
  radar: ["雷达", "Radar"],
  star: ["星星", "Star"],
  sq: ["方块", "Square"],
  circ: ["圆形", "Circle"],
  hex: ["六边形", "Hexagon"],
  drop: ["水滴", "Drop"],
  bag: ["钱袋", "Money bag"],
  talk: ["气泡", "Speech bubble"],
  cal: ["日历", "Calendar"],
  play: ["播放", "Play"],
  book: ["书本", "Book"],
  folder: ["文件夹", "Folder"],
  lens: ["放大镜", "Magnifier"],
  shield: ["盾牌", "Shield"],
  cloud: ["云朵", "Cloud"],
  heart: ["爱心", "Heart"],
};

export const lookColorNames: Record<LookColor, Pair> = {
  violet: ["紫", "Violet"],
  orange: ["橙", "Orange"],
  rose: ["玫红", "Rose"],
  teal: ["青绿", "Teal"],
  blue: ["蓝", "Blue"],
  olive: ["橄榄", "Olive"],
  brown: ["棕", "Brown"],
  graphite: ["石墨", "Graphite"],
};
