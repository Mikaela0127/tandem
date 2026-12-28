// The app's part of the buttons at the end of a chapter (endScript.js): what they show, and what comes of
// a tap.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Platform, Share, StyleSheet, View } from 'react-native';
import i18n from 'i18next';
import { useTranslation } from 'react-i18next';
import { shareFrom } from '../utils/shareFrom';
import { useKudos } from '../utils/useKudos';
import { hasProfile } from '../utils/workFacts';
import { forLog } from '../web/hideFromLog';
import { endScript, endStateJs } from './endScript';

// The buttons have a fixed height, as the room for them has: larger text would not fit in.
const MAX_SCALE = 2;

const isPlace = place => ['left', 'width', 'bottom', 'height'].every(name => Number.isFinite(place?.[name]));

/**
 * `webViewRef` and `page` as in usePageType.js; `toastTop` is where a notice stands in the reader, `below`
 * how much of the window lies under the web view. Returns the `script` for the page, what takes a tap
 * that it tells of, and a view to be drawn over the page.
 */
export function useChapterEnd({
  webViewRef,
  page,
  workId,
  workTitle,
  workDAO,
  kudoHistoryDAO,
  textScale,
  toastTop,
  below,
}) {
  const { t } = useTranslation();
  const toast = useMemo(() => ({ topOffset: toastTop }), [toastTop]);
  const { given, sending, give } = useKudos(workId, kudoHistoryDAO, { remembered: true, toast });

  const scale = Math.min(textScale, MAX_SCALE);
  const look = endStateJs({
    lang: i18n.language,
    // Android enlarges the letters of a page by itself, and nothing else in it.
    fontSize: (16 * scale) / (Platform.OS === 'android' ? textScale : 1),
    iconSize: 18 * scale,
    names: {
      kudos: t('reader_kudos'),
      sending: t('screen_work_sending'),
      given: t('reader_kudos_given'),
      share: t('reader_share'),
    },
    kudos: sending ? 'sending' : given ? 'given' : 'kudos',
  });
  useEffect(() => {
    if (page > 0) webViewRef.current?.injectJavaScript(look);
  }, [look, page, webViewRef]);

  // On an iPad and a Mac the share sheet points at a view of the app: one that lies over the button.
  const anchorRef = useRef(null);
  const [shared, setShared] = useState(null);
  const sharedAt = useRef(0);
  const share = async place => {
    // The second of two quick taps would open a second sheet.
    if (Date.now() - sharedAt.current < 1000) return;
    sharedAt.current = Date.now();
    const work = await workDAO?.get(String(workId)).catch(() => null);
    const byline = work?.author && hasProfile(work.author) && t('screen_work_by_author', { author: work.author });
    const lines = [workTitle, byline, `https://archiveofourown.org/works/${workId}`];
    setShared({ title: workTitle, message: lines.filter(Boolean).join('\n'), place: isPlace(place) ? place : null });
  };
  // Not before that view is there.
  useEffect(() => {
    if (!shared) return;
    const { title, message } = shared;
    Share.share({ title, message }, { subject: title, ...shareFrom(anchorRef) }).catch(error =>
      console.error('Error opening the share sheet:', forLog(error)),
    );
  }, [shared]);
  const place = shared?.place;

  return {
    script: `${endScript}${look}`,
    onTap: ({ action, place: at }) => {
      if (action === 'kudos') give();
      else if (action === 'share') share(at);
    },
    anchor: place ? (
      <View
        ref={anchorRef}
        collapsable={false}
        pointerEvents="none"
        style={[
          styles.anchor,
          {
            left: `${place.left * 100}%`,
            width: `${place.width * 100}%`,
            bottom: below + place.bottom,
            height: place.height,
          },
        ]}
      />
    ) : null,
  };
}

const styles = StyleSheet.create({
  anchor: { position: 'absolute' },
});
