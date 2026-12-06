import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithProviders } from '../../test/renderWithProviders';
import english from '../../locales/en.json';
import { profileAPI } from '../../api';
import SettingsPage from './SettingsPage';

const state = vi.hoisted(() => ({ profile: null, paymentStatus: { isActive: false }, flags: { i18nEnabled: true } }));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    i18n: { resolvedLanguage: 'en' },
    t: (key, values = {}) => {
      const message = key.split('.').reduce((value, part) => value?.[part], english) || key;
      return message.replace(/\{\{(\w+)\}\}/g, (_, name) => values[name] || '');
    },
  }),
}));
vi.mock('../../hooks/useProfileQuery', () => ({ useProfileQuery: () => ({ data: state.profile }), PROFILE_QUERY_KEY: ['profile'] }));
vi.mock('../../hooks/usePaymentStatusQuery', () => ({ usePaymentStatusQuery: () => ({ data: state.paymentStatus }) }));
vi.mock('../../config/brand', () => ({ BRAND: { name: 'Blopp', appVersion: '1', featureFlags: state.flags } }));
vi.mock('../../api', () => ({ profileAPI: { updateProfile: vi.fn(), deleteAccount: vi.fn() }, authAPI: { changePassword: vi.fn() }, walletAPI: { getBalance: vi.fn() } }));

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  state.profile = { name: 'Test user', gender: 'male', account_type: 'user', has_password: true, sound_enabled: true, show_online: true, read_receipts: true, privacy_settings: { showProfilePic: true } };
  state.flags.i18nEnabled = true;
  state.paymentStatus = { isActive: false };
  profileAPI.updateProfile.mockResolvedValue({ data: {} });
});

describe('SettingsPage', () => {
  it('groups privacy, app preferences, account actions and help separately', () => {
    renderWithProviders(<SettingsPage />);
    const privacy = within(screen.getByRole('region', { name: 'Privacy' }));
    const preferences = within(screen.getByRole('region', { name: 'App preferences' }));
    expect(privacy.queryByRole('switch', { name: 'Show Profile Photo' })).not.toBeInTheDocument();
    expect(privacy.queryByRole('switch', { name: 'Sound Effects' })).not.toBeInTheDocument();
    expect(preferences.getByRole('switch', { name: 'Sound Effects' })).toBeChecked();
    expect(preferences.getByRole('link', { name: /Display language/ })).toHaveAttribute('href', '/language');
    expect(screen.getByRole('navigation', { name: 'Settings sections' })).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'Account deletion' })).getByRole('button', { name: /Delete Account/ })).toBeInTheDocument();
  });

  it('saves only the changed preference and displays its new state', async () => {
    renderWithProviders(<SettingsPage />);
    const control = screen.getByRole('switch', { name: 'Sound Effects' });
    await userEvent.click(control);
    expect(profileAPI.updateProfile).toHaveBeenCalledWith({ sound_enabled: false });
    expect(control).not.toBeChecked();
    expect(within(control).getByText('Off')).toBeInTheDocument();
    expect(localStorage.getItem('settings_sound')).toBe('false');
  });

  it('restores the preference when saving fails', async () => {
    profileAPI.updateProfile.mockRejectedValueOnce(new Error('Offline'));
    renderWithProviders(<SettingsPage />);
    const control = screen.getByRole('switch', { name: 'Sound Effects' });
    await userEvent.click(control);
    await waitFor(() => expect(control).toBeChecked());
    expect(localStorage.getItem('settings_sound')).toBe('true');
  });

  it('keeps account-only privacy and deletion controls hidden for guests', () => {
    state.profile = { ...state.profile, account_type: 'guest', has_password: false };
    renderWithProviders(<SettingsPage />);
    expect(screen.queryByRole('switch', { name: 'Show Profile Photo' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Blocked Users/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Change Password/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Delete Account/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Account deletion' })).not.toBeInTheDocument();
  });

  it('offers working verification, payment history and matching destinations', () => {
    renderWithProviders(<SettingsPage />);
    expect(screen.getByRole('link', { name: /Account verification/ })).toHaveAttribute('href', '/verify');
    expect(screen.getByRole('link', { name: /Payment history/ })).toHaveAttribute('href', '/transactions');
    expect(screen.getByRole('link', { name: /Call preferences/ })).toHaveAttribute('href', '/call-connect');
    expect(screen.getAllByRole('switch')).toHaveLength(3);
  });

  it('uses earnings and availability destinations for earners', () => {
    state.profile = { ...state.profile, gender: 'female' };
    renderWithProviders(<SettingsPage />);
    expect(screen.getByRole('link', { name: /Earnings & payouts/ })).toHaveAttribute('href', '/earner-earnings');
    expect(screen.getByRole('link', { name: /Call availability/ })).toHaveAttribute('href', '/earner-standby');
    expect(screen.queryByRole('link', { name: /Payment history/ })).not.toBeInTheDocument();
  });

  it('hides disabled product features', () => {
    state.flags.i18nEnabled = false;
    renderWithProviders(<SettingsPage />);
    expect(screen.queryByRole('link', { name: /Display language/ })).not.toBeInTheDocument();
  });

  it('opens password confirmation without submitting an account change', async () => {
    renderWithProviders(<SettingsPage />);
    await userEvent.click(screen.getByRole('button', { name: /Change Password/ }));
    expect(screen.getByRole('dialog', { name: 'Change password' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(profileAPI.deleteAccount).not.toHaveBeenCalled();
  });
});
