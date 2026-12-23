import React from 'react';
import { Modal } from 'react-native';

const ORIENTATIONS = ['portrait', 'landscape'];

/**
 * React Native's Modal, for every dialog of the app. On iOS a dialog that does not name
 * landscape turns the whole app to portrait while it is open.
 */
const AppModal = props => <Modal supportedOrientations={ORIENTATIONS} {...props} />;

export default AppModal;
