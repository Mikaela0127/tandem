import React from 'react';
import { Modal } from 'react-native';
import { guardDialogs, useEscape } from '../../utils/keyCommands';
import { IS_ANDROID_TABLET } from '../../utils/tablet';

const ORIENTATIONS = ['portrait', 'landscape'];

/**
 * React Native's Modal, for every dialog of the app. On iOS a dialog that does not name
 * landscape turns the whole app to portrait while it is open. On a tablet Escape closes it, and
 * the shortcuts of the page under it rest.
 */
const AppModal = props => {
  useEscape(props.onRequestClose, { active: props.visible !== false, blocks: true });
  const onShow = event => {
    guardDialogs();
    props.onShow?.(event);
  };
  return <Modal supportedOrientations={ORIENTATIONS} {...props} onShow={IS_ANDROID_TABLET ? onShow : props.onShow} />;
};

export default AppModal;
