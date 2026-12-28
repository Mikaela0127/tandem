import { useEffect } from 'react';
import { AccessibilityInfo, Platform } from 'react-native';
import { useIsFocused } from '@react-navigation/native';

/**
 * Has VoiceOver read `question` (null for none) when it comes, or once its page is in front. For TalkBack the
 * question itself needs a live region, which does nothing on iOS.
 */
export function useReadOut(question) {
  const said = useIsFocused() ? question : null;
  useEffect(() => {
    // Queued: VoiceOver is often still speaking about the button that was tapped.
    if (said && Platform.OS === 'ios') AccessibilityInfo.announceForAccessibilityWithOptions(said, { queue: true });
  }, [said]);
}
