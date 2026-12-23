// Archivos que electron-vite copia junto al proceso principal y devuelve como ruta.
declare module '*?asset' {
  const ruta: string
  export default ruta
}
