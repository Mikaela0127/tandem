import React, { useMemo } from 'react';
import RenderHtml from 'react-native-render-html';
import { column, IS_TABLET } from '../../utils/tablet';
import { radius } from '../../utils/tokens';
import { useWindowWidth } from '../../utils/windowSize';

// `tabletInset`: on an iPad, how much narrower than the page's column the text is. An
// image as wide as `contentWidth` would otherwise stick out of its card. `contentWidth`:
// the width itself, where the text is not in that column.
export default function HtmlTextRenderer({
  html,
  currentTheme,
  extraTagsStyles = {},
  tabletInset = 40,
  contentWidth: givenWidth,
}) {
  const width = useWindowWidth();
  const contentWidth =
    givenWidth ?? (IS_TABLET ? Math.min(width, column.maxWidth) - tabletInset : width - 40);

  const tagsStyles = useMemo(
    () => ({
      blockquote: {
        backgroundColor: currentTheme.inputBackground,
        padding: 12,
        borderLeftWidth: 4,
        borderLeftColor: currentTheme.primaryColor,
        marginVertical: 10,
        borderRadius: radius.inset,
      },
      a: {
        color: currentTheme.primaryColor,
        textDecorationLine: 'underline',
      },
      h1: { color: currentTheme.textColor, fontSize: 20, marginBottom: 10 },
      h2: { color: currentTheme.textColor, fontSize: 18, marginBottom: 8 },
      h3: { color: currentTheme.textColor, fontSize: 16, marginBottom: 6 },
      p: {
        color: currentTheme.textColor,
        marginBottom: 10,
        lineHeight: 22,
      },
      li: {
        color: currentTheme.textColor,
      },
      ...extraTagsStyles,
    }),
    [currentTheme, extraTagsStyles],
  );

  if (!html) return null;

  return (
    <RenderHtml
      contentWidth={contentWidth}
      source={{ html: typeof html === 'string' ? html : html.toString() }}
      baseStyle={{
        color: currentTheme.textColor,
        fontSize: 16,
      }}
      tagsStyles={tagsStyles}
    />
  );
}