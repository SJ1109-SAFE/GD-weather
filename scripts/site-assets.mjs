export const assetTypes = 'css|js|png|webp|jpe?g|svg|ico|gif|avif|woff2?|ttf';

export function htmlAssets() {
  return new RegExp(`\\b(src|href)=(['"])(/?[\\w.-]+\\.(?:${assetTypes}))\\2`, 'gi');
}

export function cssAssets() {
  return new RegExp(`url\\(\\s*(['"]?)(/?[\\w.-]+\\.(?:${assetTypes}))\\1\\s*\\)`, 'gi');
}
