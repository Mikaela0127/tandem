// A comment drawn anew (another text size, scrolled away) keeps the request on its way.
import React from 'react';
import { act, create } from 'react-test-renderer';
import { CommentTranslation, stopTranslating } from '../../main/components/Reader/CommentTranslation';

jest.mock('react-native', () => ({
  ActivityIndicator: 'ActivityIndicator',
  StyleSheet: { create: styles => styles },
  Text: 'Text',
  TouchableOpacity: 'TouchableOpacity',
  View: 'View',
}));
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: key => key }) }));
jest.mock('../../main/translation/commentText', () => ({ commentLanguage: () => 'en' }));
const mockTranslate = jest.fn();
jest.mock('../../main/screens/translation/resultTranslation', () => ({
  ResultAttribution: 'ResultAttribution',
  translateComment: (...args) => mockTranslate(...args),
}));

const comment = { id: 7, text: 'Lovely chapter' };
const draw = (kept, size) => (
  <CommentTranslation key={size} comment={comment} theme={{}} kept={kept}>
    {null}
  </CommentTranslation>
);
const texts = tree => tree.root.findAll(node => node.type === 'Text').map(node => node.props.children);

let answer;
beforeEach(() => {
  mockTranslate.mockReset();
  mockTranslate.mockImplementation(() => new Promise(resolve => (answer = resolve)));
});

test('the translation arrives in the comment drawn anew, and is asked for once', async () => {
  const kept = new Map();
  let tree;
  await act(async () => (tree = create(draw(kept, 1))));
  await act(async () => tree.root.findByType('TouchableOpacity').props.onPress());
  await act(async () => tree.update(draw(kept, 2)));
  expect(tree.root.findByType('TouchableOpacity').props.disabled).toBe(true);

  await act(async () => answer({ text: '很棒的一章', madeBy: [] }));
  expect(texts(tree)).toContain('很棒的一章');
  expect(tree.root.findByType('TouchableOpacity').props.disabled).toBe(false);
  expect(mockTranslate).toHaveBeenCalledTimes(1);
});

test('leaving the screen ends what is on its way', async () => {
  const kept = new Map();
  let tree;
  await act(async () => (tree = create(draw(kept, 1))));
  await act(async () => tree.root.findByType('TouchableOpacity').props.onPress());
  stopTranslating(kept);
  expect(mockTranslate.mock.calls[0][2].aborted).toBe(true);
  await act(async () => answer({ text: '太晚' }));
  expect(kept.get(7)).toBeUndefined();
});
