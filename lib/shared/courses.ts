/** The order dishes come to the table in; 0 comes at once. */
const COURSES = Object.freeze([
  { value: 0, label: "Sırasız" },
  { value: 1, label: "Başlangıç" },
  { value: 2, label: "Ana yemek" },
  { value: 3, label: "Tatlı" },
] as const);

const courseName = (course: number): string =>
  COURSES.find(({ value }) => value === course)?.label ?? "";

export { courseName, COURSES };
