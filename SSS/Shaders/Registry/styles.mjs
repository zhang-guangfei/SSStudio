// Only data is imported by project/card parsers. No WebGL context is needed.
export const renderStyles=Object.freeze({svs:'SVS',mtoon:'MToon'});
export const normalizeRenderStyle=style=>['studio','cel','pbr'].includes(style)?'svs':style;
