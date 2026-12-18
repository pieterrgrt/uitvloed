// De voorpagina verwijst voor de og-tags naar het omslagbeeld van het uitgelichte boek.
export default {
  eleventyComputed: {
    ogbeeld: ({ site }) => `${site.url}/og/index.png`,
  },
};
