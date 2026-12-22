// Colours of the reader's page: CSS variables, and the inline colours that stand above a
// work's own style.

export const pageVariables = theme => ({
  '--bg-color': theme.backgroundColor,
  '--text-color': theme.textColor,
  '--secondary-text-color': theme.secondaryTextColor,
  '--card-bg-color': theme.cardBackground,
  '--input-bg-color': theme.inputBackground,
  '--border-color': theme.borderColor,
  '--primary-color': theme.primaryColor,
  '--icon-color': theme.iconColor,
  '--placeholder-color': theme.placeholderColor,
});

/**
 * Sets the colours on a loaded page: no reload, so the reader's place stays. Links name
 * the variable, so that those taken out of the page (originals hidden behind their
 * translation) have the present colour when they come back.
 */
export const pageThemeJs = theme => `
    (function (vars) {
      for (var name in vars) document.documentElement.style.setProperty(name, vars[name]);
      document.body.style.backgroundColor = vars['--bg-color'];
      document.body.style.color = vars['--text-color'];
      document.querySelectorAll('a').forEach(function (a) { a.style.color = 'var(--primary-color)'; });
    })(${JSON.stringify(pageVariables(theme))});
    true;
`;
