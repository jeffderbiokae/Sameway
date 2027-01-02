import { fireEvent, render, screen } from '@testing-library/react-native';
import { Linking } from 'react-native';

import HelpScreen from '@/app/help';
import { FAQ, searchFaq } from '@/lib/faq';
import { SITE_URL } from '@/lib/links';

jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));
jest.mock('expo-constants', () => ({ expoConfig: { version: '0.1.0' } }));

describe('searchFaq', () => {
  test('an empty search shows every question', () => {
    expect(searchFaq('  ')).toHaveLength(FAQ.length);
  });

  test('finds questions holding every word, in any case', () => {
    const found = searchFaq('Mobile MONEY');
    expect(found.map((f) => f.question)).toEqual(['How do I pay?']);
  });

  test('finds nothing for unknown words', () => {
    expect(searchFaq('helicopter')).toEqual([]);
  });
});

describe('<HelpScreen />', () => {
  test('filters the answers as you type', async () => {
    await render(<HelpScreen />);
    expect(screen.getByText('How do I pay?')).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('Search'), 'parent');
    expect(screen.queryByText('How do I pay?')).toBeNull();
    expect(screen.getByText('I am under 18. Can I use SameWay?')).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('Search'), 'helicopter');
    expect(screen.getByText('No answer found. Try another word.')).toBeTruthy();
  });

  test('links to the team and shows the version', async () => {
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    await render(<HelpScreen />);
    await fireEvent.press(screen.getByRole('button', { name: 'Contact the SameWay team' }));
    expect(open).toHaveBeenCalledWith(SITE_URL);
    expect(screen.getByText('SameWay version 0.1.0')).toBeTruthy();
  });
});
