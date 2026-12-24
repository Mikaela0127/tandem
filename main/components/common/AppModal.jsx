import React from 'react';
import { Modal } from 'react-native';
import { useEscape } from '../../utils/keyCommands';

const ORIENTATIONS = ['portrait', 'landscape'];

/**
 * React Native's Modal, for every dialog of the app. On iOS a dialog that does not name
 * landscape turns the whole app to portrait while it is open. On an iPad Escape closes it, and
 * the shortcuts of the page under it rest.
 */
const AppModal = props => {
  useEscape(props.onRequestClose, { active: props.visible !== false, blocks: true });
  return <Modal supportedOrientations={ORIENTATIONS} {...props} />;
};

export default AppModal;
