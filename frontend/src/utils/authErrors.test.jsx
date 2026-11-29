import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { friendlyAuthError } from './authErrors';
import { AuthError } from '../components/auth/authUi';

const http = (status, data) => ({ response: { status, data }, message: `Request failed with status code ${status}` });

describe('friendlyAuthError', () => {
  it('never leaks the raw axios message', () => {
    expect(friendlyAuthError(http(500, ''), 'fallback')).not.toMatch(/status code/i);
    expect(friendlyAuthError({ request: {}, message: 'Network Error' }, 'x')).not.toMatch(/network error/i);
  });

  it('passes through a message the server wrote, even on 5xx', () => {
    expect(friendlyAuthError(http(400, { error: 'Incorrect code. Please try again.' }), 'x')).toBe('Incorrect code. Please try again.');
    expect(friendlyAuthError(http(502, { error: 'SMS to this country is not enabled yet.' }), 'x')).toBe('SMS to this country is not enabled yet.');
  });

  it('keeps generated messages short', () => {
    expect(friendlyAuthError(http(500, ''), 'x')).toBe('Something went wrong. Try again');
    expect(friendlyAuthError(http(429, {}), 'x')).toBe('Too many attempts. Try again shortly');
    expect(friendlyAuthError(http(503, ''), 'x')).toBe('Service unavailable. Try again shortly');
    expect(friendlyAuthError({ request: {} }, 'x')).toBe("Can't reach the server");
  });

  it('uses the fallback for non-network errors and unknown 4xx', () => {
    expect(friendlyAuthError(new Error('x is not a function'), 'Guest login failed')).toBe('Guest login failed');
    expect(friendlyAuthError(http(404, ''), 'Guest login failed')).toBe('Guest login failed');
  });
});

describe('AuthError', () => {
  it('renders nothing without a message', () => {
    const { container } = render(<AuthError>{''}</AuthError>);
    expect(container).toBeEmptyDOMElement();
  });

  it('is a single announced line with no buttons', () => {
    render(<AuthError>Could not send the code</AuthError>);
    expect(screen.getByRole('alert')).toHaveTextContent('Could not send the code');
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});