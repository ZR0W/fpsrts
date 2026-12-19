// Where the images and sounds in client/public are served from: next to this build's code, so browsers keep them for good.
export const fileUrl = (name: string) => new URL(`../files/${name}`, import.meta.url).href;
