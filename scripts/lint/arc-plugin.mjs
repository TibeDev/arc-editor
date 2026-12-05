// Arc's project lint rules, loaded by oxlint.config.ts through Oxlint JS plugins.

const nameAttributes = new Set(["aria-label", "aria-labelledby", "title", "label"]);

function isIconOnly(children) {
  const meaningful = children.filter((child) => !(child.type === "JSXText" && child.value.trim() === ""));
  if (meaningful.length === 0) return false;
  return meaningful.every(
    (child) =>
      child.type === "JSXElement" &&
      child.openingElement.name.type === "JSXIdentifier" &&
      /^[A-Z]/.test(child.openingElement.name.name) &&
      child.children.length === 0,
  );
}

const iconButtonName = {
  meta: {
    type: "problem",
    messages: {
      missing: "Icon-only button needs an accessible name: add aria-label (or use IconButton with label).",
    },
    schema: [],
  },
  create(context) {
    return {
      JSXElement(node) {
        const opening = node.openingElement;
        if (opening.name.type !== "JSXIdentifier") return;
        if (opening.attributes.some((attribute) => attribute.type === "JSXSpreadAttribute")) return;
        const names = new Set(opening.attributes.map((attribute) => attribute.name.name));
        if ([...nameAttributes].some((name) => names.has(name))) return;
        const tag = opening.name.name;
        const iconOnlyButton = tag === "button" && isIconOnly(node.children);
        const iconOnlyPrimitive = tag === "Button" && names.has("iconOnly");
        if (iconOnlyButton || iconOnlyPrimitive) context.report({ node: opening, messageId: "missing" });
      },
    };
  },
};

export default {
  meta: { name: "arc" },
  rules: { "icon-button-name": iconButtonName },
};
