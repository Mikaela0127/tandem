// Kudos for a work: the same from its page and from the end of a chapter.
import { useCallback, useEffect, useState } from 'react';
import Toast from 'react-native-toast-message';
import { useTranslation } from 'react-i18next';
import { RateLimitedError } from '../web/ao3Pace';
import { Ao3Refusal } from '../web/other/ao3Answer';
import sendKudo, { isLoggedIn } from '../web/other/kudoRequest';
import { noticeUnlessShown } from '../web/pauseNotice';
import { forLog } from '../web/hideFromLog';

// A work can have more than one heart: the reader lies on the page of the work, and the next chapter can open before
// AO3 has answered. They fill together, and only one of them sends.
const underWay = new Set();
const hearts = new Set();
const tellHearts = (id, news) => hearts.forEach(hear => hear(id, news));

// Until there is an answer no heart of the work can be tapped again. Each request has a limit (pacedFetch.js), but not
// the page of the work where it comes through the WebView (requestManager.js). The text of a long work comes twice
// before the answer, so this is as long as a request in the background has (ao3Pace.js).
const PATIENCE_MS = 3 * 60 * 1000;
const inTime = sent => {
  let timer;
  const late = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('No answer to kudos')), PATIENCE_MS);
  });
  return Promise.race([sent, late]).finally(() => clearTimeout(timer));
};

async function keep(workId, answer, kudoHistoryDAO) {
  try {
    // Kudos from before keep the day that the history has for them.
    if (answer !== 'sent' && (await kudoHistoryDAO?.get(workId))) return;
    await kudoHistoryDAO?.add({ workId, date: Date.now() });
  } catch (error) {
    console.error('Error keeping kudos in the history:', forLog(error));
  }
}

/**
 * The heart of a work: whether kudos are given or on their way, and how to give them.
 * @param {object} [options]
 * @param {boolean} [options.remembered] - It is full from the start if the history has kudos for the work. Whether the
 *   account that is logged in has left them, a tap asks AO3.
 * @param {object} [options.toast] - Where the notices stand on this page, for Toast.show.
 */
export function useKudos(workId, kudoHistoryDAO, { remembered = false, toast } = {}) {
  const { t } = useTranslation();
  const id = String(workId);
  const [given, setGiven] = useState(false);
  // The history does not say whose they were: they can be from before the login, or from another account.
  const [inHistory, setInHistory] = useState(false);
  const [sending, setSending] = useState(() => underWay.has(id));

  useEffect(() => {
    const hear = (of, news) => {
      if (of !== id) return;
      if (news === 'given') setGiven(true);
      else setSending(news === 'sending');
    };
    hearts.add(hear);
    // The answer can have come since this was drawn.
    setSending(underWay.has(id));
    return () => {
      hearts.delete(hear);
    };
  }, [id]);

  useEffect(() => {
    if (!remembered) return;
    kudoHistoryDAO?.get(workId).then(entry => entry && setInHistory(true), () => {});
  }, [workId, kudoHistoryDAO, remembered]);

  const give = useCallback(async () => {
    const tellBefore = () => Toast.show({ type: 'info', text1: t('screen_work_toast_kudo_before'), ...toast });
    const tellFailed = message => Toast.show({ type: 'error', text1: t('general_error'), text2: message, ...toast });
    // A heart that is full has not failed.
    const tellNoAnswer = () => (inHistory ? tellBefore() : tellFailed(t('screen_work_toast_failed_to_send_kudo')));
    if (underWay.has(id)) return;
    if (given) {
      tellBefore();
      return;
    }
    underWay.add(id);
    try {
      // For a guest AO3 cannot tell: it goes by the network.
      if (inHistory && !(await isLoggedIn())) {
        tellBefore();
        return;
      }
      tellHearts(id, 'sending');
      const answer = await inTime(inHistory ? sendKudo(workId, { asMember: true }) : sendKudo(workId));
      if (!answer) {
        tellNoAnswer();
        return;
      }
      await keep(workId, answer, kudoHistoryDAO);
      // Only now: one that was drawn meanwhile has not found them in the history, and hears of them here.
      tellHearts(id, 'given');
      if (answer === 'before' || (answer === 'given' && inHistory)) tellBefore();
      else Toast.show({ type: 'success', text1: t('general_success'), text2: t('screen_work_toast_kudo_sent'), ...toast });
    } catch (error) {
      // The notice of the pause says when to try again. The page of the work is asked for first, and where that is
      // refused during a pause, nobody has told it yet.
      if (error instanceof RateLimitedError) {
        noticeUnlessShown(error);
        return;
      }
      if (error instanceof Ao3Refusal) tellFailed(error.message);
      else tellNoAnswer();
    } finally {
      underWay.delete(id);
      tellHearts(id, 'answered');
    }
  }, [id, workId, given, inHistory, kudoHistoryDAO, t, toast]);

  return { given: given || inHistory, sending, give };
}
