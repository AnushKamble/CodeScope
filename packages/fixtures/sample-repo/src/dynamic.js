export async function loadPlugin(name) {
  return import(`./plugins/${name}.js`);
}
