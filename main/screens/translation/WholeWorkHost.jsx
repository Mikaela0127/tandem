// Mounted once at the app root. Runs whole-work jobs only while the app is in the
// foreground (decision D2) and segments their chapters in a hidden WebView with the
// reader's own scripts, so paragraphs hash exactly as the reader makes them (D3).

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, DeviceEventEmitter, StyleSheet, View } from 'react-native';
import { WebView } from 'react-native-webview';
import { downloadChapter, getDownloaded, isDownloaded } from '../../downloads/Downloader';
import { fetchChapterWithTheme } from '../../web/worksScreen/fetchChapter';
import { applyWordReplaceRules } from '../../reader/wordRules';
import { positionScript } from '../../reader/positionScript';
import { TRANSLATION_SCRIPT_BODY, translationCommandJs } from '../../reader/translationScript';
import { idNow } from '../../storage/chapterIds';
import { authorWish } from '../../translation/authorWishes';
import { noteWish } from '../../translation/wishAnswers';
import { hiddenFromScreenReader } from '../../utils/accessibility';
import { attachWholeWorkHost, wholeWorkJobs } from './wholeWorkJobs';

const SEGMENT_TIMEOUT_MS = 30_000;

// The hidden page loads nothing and runs none of its own scripts: it only needs the
// text. Inline styles stay (the reader's theme). The scripts React Native injects are
// not subject to the policy. It sits in <head>, outside the blocks that are segmented.
const PAGE_POLICY =
  '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; img-src data:">';

export function withPagePolicy(html) {
  const s = String(html ?? '');
  const m = /<head[^>]*>/i.exec(s);
  return m ? s.slice(0, m.index + m[0].length) + PAGE_POLICY + s.slice(m.index + m[0].length) : PAGE_POLICY + s;
}

function pageScript(key) {
  return `${positionScript(key)}
${TRANSLATION_SCRIPT_BODY}
if (window.ReactNativeWebView) {
  window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'job-ready', key: TDM_CHAPTER_KEY }));
}
true;`;
}

// What the author says on a page against translating the work is known for all of it from then on.
async function noteWishOn(page, workId, settingsDAO) {
  const words = authorWish({ page });
  if (words) await noteWish(workId, words, (await settingsDAO.getSettings()).isIncognitoMode === false);
}

// The page obeys only commands that carry its own key.
const initFor = key => translationCommandJs({ cmd: 'init', key, target: 'zh-Hans', mode: 'bilingual', style: 'plain' });

export default function WholeWorkHost({ workDAO, settingsDAO, theme }) {
  const [page, setPage] = useState(null); // { key, html, js }
  const webRef = useRef(null);
  const pendingRef = useRef(null);
  const seqRef = useRef(0);
  const depsRef = useRef({ workDAO, settingsDAO, theme });
  depsRef.current = { workDAO, settingsDAO, theme };

  useEffect(() => {
    // One chapter at a time; a newer request replaces an older one. Once `signal`
    // fires (the job was paused, cancelled or sent to the background), nothing more
    // is fetched or rendered for it.
    const segments = async (workId, chapterId, signal) => {
      const stopIfCancelled = () => {
        if (signal?.aborted) throw new Error('Cancelled');
      };
      if (!(await isDownloaded(workId, chapterId))) {
        stopIfCancelled();
        await downloadChapter(workId, chapterId, signal);
        // The work page's chapter list shows it as downloaded, as for CO3's own queue.
        DeviceEventEmitter.emit('download_completed', { chapterId: String(idNow(chapterId)), success: true });
      }
      const { settingsDAO: dao, theme: th } = depsRef.current;
      if (!dao) throw new Error('Settings are not ready');
      const chapter = await fetchChapterWithTheme(workId, chapterId, th, dao);
      await noteWishOn(chapter, workId, dao);
      const html = await applyWordReplaceRules(chapter);
      stopIfCancelled();
      return new Promise((resolve, reject) => {
        pendingRef.current?.fail(new Error('Replaced'));
        seqRef.current += 1;
        const key = `job:${workId}:${chapterId}:${seqRef.current}`;
        const finish = (settle, value) => {
          const p = pendingRef.current;
          if (!p || p.key !== key) return;
          clearTimeout(p.timer);
          signal?.removeEventListener('abort', onAbort);
          pendingRef.current = null;
          setPage(null);
          settle(value);
        };
        const onAbort = () => finish(reject, new Error('Cancelled'));
        pendingRef.current = {
          key,
          timer: setTimeout(() => finish(reject, new Error('Segmenting timed out')), SEGMENT_TIMEOUT_MS),
          done: segs => finish(resolve, segs),
          fail: e => finish(reject, e),
        };
        signal?.addEventListener('abort', onAbort);
        setPage({ key, html: withPagePolicy(html), js: pageScript(key) });
      });
    };
    const lookInto = async (workId, chapterIds) => {
      for (const id of new Set(chapterIds)) {
        try {
          if (!(await isDownloaded(workId, id))) continue;
          const [html] = await getDownloaded(workId, id);
          await noteWishOn(html, workId, depsRef.current.settingsDAO);
        } catch {
          // Its page is looked at again before it is sent.
        }
      }
    };
    const detach = attachWholeWorkHost({
      segments,
      lookInto,
      get workDAO() {
        return depsRef.current.workDAO;
      },
    });
    wholeWorkJobs.init().catch(() => undefined);
    return () => {
      detach();
      pendingRef.current?.fail(new Error('Host unmounted'));
    };
  }, []);

  // 'inactive' (a call, Control Center) is not the background: jobs keep going.
  useEffect(() => {
    const sub = AppState.addEventListener('change', state => wholeWorkJobs.setActive(state !== 'background'));
    return () => sub.remove();
  }, []);

  const onMessage = useCallback(event => {
    let data = null;
    try {
      data = JSON.parse(event.nativeEvent.data);
    } catch {
      return;
    }
    const p = pendingRef.current;
    if (!p || !data || data.key !== p.key) return;
    if (data.type === 'job-ready') webRef.current?.injectJavaScript(initFor(p.key));
    else if (data.type === 'tr:segments') p.done(data.segments);
  }, []);

  const onFail = useCallback(() => pendingRef.current?.fail(new Error('Page failed')), []);

  if (!page) return null;
  return (
    <View style={styles.hidden} pointerEvents="none" {...hiddenFromScreenReader(true)}>
      <WebView
        key={page.key}
        ref={webRef}
        source={{ html: page.html }}
        injectedJavaScript={page.js}
        onMessage={onMessage}
        originWhitelist={['*']}
        javaScriptEnabled
        javaScriptCanOpenWindowsAutomatically={false}
        setSupportMultipleWindows={false}
        mediaPlaybackRequiresUserAction
        cacheEnabled={false}
        onShouldStartLoadWithRequest={req => {
          const url = req.url ?? '';
          return url === 'about:blank' || url.startsWith('about:blank#');
        }}
        onError={onFail}
        onRenderProcessGone={onFail}
        onContentProcessDidTerminate={onFail}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  hidden: { position: 'absolute', left: -10, top: -10, width: 1, height: 1, opacity: 0, overflow: 'hidden' },
});
