// Vite `?inline` CSS 导入的类型声明（CSS 文本随模块打包，登录后才注入）
declare module '*.css?inline' {
  const css: string;
  export default css;
}
