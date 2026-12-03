module.exports = {
  content: ["./*.html"],
  theme: {
    extend: {
      colors: { constructor: "#123456", toString: { DEFAULT: "#654321" } },
      spacing: { __proto__: "3px" },
    },
  },
};
