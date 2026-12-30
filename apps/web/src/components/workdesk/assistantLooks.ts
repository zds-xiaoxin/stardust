import { STARDUST_STAR_PATH } from "../starShape";

/**
 * The avatar shapes and colours. The first eight shapes are the automatic ones. `ex` marks a
 * 100×100 drawing; without it the path is drawn on a 32×32 grid. `ey` and `dx` place the eyes.
 */
export const shapes = {
  crown: {
    d: "M9 38Q6 19 20 27L32 35Q36 38 39 32L46 17Q51 7 57 18L64 33Q66 38 71 35L83 27Q96 19 92 40L86 73Q84 86 72 86H29Q16 86 14 73Z",
    ey: 59,
    dx: 11,
    ex: 50,
  },
  launch: {
    d: "M15 55C13 37 33 14 45 7Q50 4 55 7C68 15 87 36 85 55L94 73Q98 85 85 82L71 79Q64 84 50 84Q36 84 29 79L15 82Q2 85 6 73Z M37 87Q50 92 63 87L57 94Q50 102 43 94Z",
    ey: 53,
    dx: 11,
    ex: 50,
  },
  page: {
    d: "M15 28Q15 12 31 12H57L57 30Q57 40 67 40H86V73Q86 89 70 89H30Q15 89 15 73Z M64 14L84 33H69Q64 33 64 28Z",
    ey: 57,
    dx: 11,
    ex: 47,
  },
  radar: {
    d: "M14 50Q15 32 35 29L47 28L58 15A8 8 0 1 1 64 20L58 28L66 29Q85 32 86 50L91 51Q96 52 96 59V65Q96 72 89 73L84 74Q80 88 63 89H37Q19 88 16 74L11 73Q4 72 4 65V59Q4 52 9 51Z",
    ey: 58,
    dx: 11,
    ex: 50,
  },
  star: {
    d: STARDUST_STAR_PATH,
    ey: 17.9,
    dx: 4.4,
  },
  sq: {
    d: "M12 3.5H20Q28.5 3.5 28.5 12V20Q28.5 28.5 20 28.5H12Q3.5 28.5 3.5 20V12Q3.5 3.5 12 3.5Z",
    ey: 16,
    dx: 4.9,
  },
  circ: {
    d: "M16 2.4A13.6 13.6 0 1 1 15.99 2.4Z",
    ey: 16,
    dx: 4.8,
  },
  hex: {
    d: "M12.36 3.5Q16 1.4 19.64 3.5L25.01 6.6Q28.64 8.7 28.64 12.9L28.64 19.1Q28.64 23.3 25.01 25.4L19.64 28.5Q16 30.6 12.36 28.5L6.99 25.4Q3.36 23.3 3.36 19.1L3.36 12.9Q3.36 8.7 6.99 6.6Z",
    ey: 16,
    dx: 4.8,
  },
  drop: {
    d: "M50 4Q54 4 58 9C72 27 87 43 87 61C87 80 71 94 50 94C29 94 13 80 13 61C13 43 28 27 42 9Q46 4 50 4Z",
    ey: 61,
    dx: 11,
    ex: 50,
  },
  bag: {
    d: "M31 7Q35 3 42 7Q50 11 58 7Q65 3 69 7Q73 11 69 17L62 28C79 36 93 55 93 71Q93 94 68 94H32Q7 94 7 71C7 55 21 36 38 28L31 17Q27 11 31 7Z",
    ey: 64,
    dx: 11,
    ex: 50,
  },
  talk: {
    d: "M25 11H75Q95 11 95 31V55Q95 75 75 75H53L29 93Q20 98 20 88V74Q5 70 5 55V31Q5 11 25 11Z",
    ey: 43,
    dx: 11,
    ex: 50,
  },
  cal: {
    d: "M29.5 2H29.5Q37 2 37 9.5V26.5Q37 34 29.5 34H29.5Q22 34 22 26.5V9.5Q22 2 29.5 2ZM70.5 2H70.5Q78 2 78 9.5V26.5Q78 34 70.5 34H70.5Q63 34 63 26.5V9.5Q63 2 70.5 2ZM26 19H74Q93 19 93 38V76Q93 95 74 95H26Q7 95 7 76V38Q7 19 26 19Z",
    ey: 60,
    dx: 11,
    ex: 50,
  },
  play: {
    d: "M11 16Q11 1 25 8L89 40Q103 50 89 60L25 92Q11 99 11 84Z",
    ey: 50,
    dx: 11,
    ex: 43,
  },
  book: {
    d: "M6 15Q6 6 16 7Q38 9 50 30Q62 9 84 7Q94 6 94 15V72Q94 80 85 80Q67 80 57 90Q50 97 43 90Q33 80 15 80Q6 80 6 72Z",
    ey: 55,
    dx: 11,
    ex: 50,
  },
  folder: {
    d: "M5 18Q5 8 16 8H38Q45 8 47 15L51 27H82Q95 27 95 40V75Q95 89 82 89H18Q5 89 5 75Z",
    ey: 58,
    dx: 11,
    ex: 50,
  },
  lens: {
    d: "M43 4A39 39 0 1 1 42.9 4Z M60 74L74 60L94 80Q101 87 94 94Q87 101 80 94Z",
    ey: 43,
    dx: 11,
    ex: 43,
  },
  shield: {
    d: "M50 3Q66 15 86 14Q94 14 94 22V44Q94 76 56 95Q50 98 44 95Q6 76 6 44V22Q6 14 14 14Q34 15 50 3Z",
    ey: 46,
    dx: 11,
    ex: 50,
  },
  cloud: {
    d: "M26 85C12 85 3 75 3 63C3 52 10 44 20 42C22 25 35 13 51 13C66 13 78 23 81 37C91 40 97 50 97 62C97 75 88 85 74 85Z",
    ey: 57,
    dx: 11,
    ex: 50,
  },
  heart: {
    d: "M50 93Q46 93 42 90C19 73 4 57 4 36C4 20 15 9 30 9Q42 9 50 20Q58 9 70 9C85 9 96 20 96 36C96 57 81 73 58 90Q54 93 50 93Z",
    ey: 42,
    dx: 11,
    ex: 50,
  },
} as const;

export type LookShape = keyof typeof shapes;
export const lookShapes = Object.keys(shapes) as readonly LookShape[];
export const isLookShape = (value: string): value is LookShape => Object.hasOwn(shapes, value);

export const lookColors = [
  { id: "violet", light: "#8271e6", dark: "#a492ff" },
  { id: "orange", light: "#df8050", dark: "#f49b68" },
  { id: "rose", light: "#d66888", dark: "#f086a7" },
  { id: "teal", light: "#399885", dark: "#64c4ad" },
  { id: "blue", light: "#4F78B6", dark: "#7096D1" },
  { id: "olive", light: "#7D893D", dark: "#9AA956" },
  { id: "brown", light: "#887064", dark: "#A98D7F" },
  { id: "graphite", light: "#636C79", dark: "#939DAB" },
] as const;

export type LookColor = (typeof lookColors)[number]["id"];
export const lookColorOf = (id: string) => lookColors.find((color) => color.id === id);
