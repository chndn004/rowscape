import {
  darkColors,
  fontFamily,
  fontSize,
  fontWeight,
  lightColors,
  radii,
  space,
} from '@chandan-labs/tokens';

type TokenTree = { readonly [key: string]: string | TokenTree };

const declarations = (tree: TokenTree, path: string[] = []): string[] =>
  Object.entries(tree).flatMap(([key, value]) =>
    typeof value === 'string'
      ? [`--ui-${[...path, key].join('-')}: ${value};`]
      : declarations(value, [...path, key]),
  );

/**
 * Applies @chandan-labs/tokens as the same --ui-* variables the React demo gets from @chandan-labs/ui,
 * so the Rowscape grid (which reads them) looks identical in both demos.
 */
export function applyDesignTokens() {
  const base = declarations({ color: lightColors, space, radii, fontFamily, fontSize, fontWeight });
  const dark = declarations({ color: darkColors });
  const style = document.createElement('style');
  style.textContent = `:root { ${base.join(' ')} }
@media (prefers-color-scheme: dark) { :root { ${dark.join(' ')} } }`;
  document.head.prepend(style);
}
