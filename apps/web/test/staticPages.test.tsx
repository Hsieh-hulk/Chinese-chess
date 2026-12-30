// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { App } from '../src/App.tsx';
import { Home } from '../src/Home.tsx';
import { hashPath, navigate, routeHref } from '../src/router.tsx';
import { createFakeConnection } from './fakeConnection.ts';

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  window.history.replaceState(null, '', '/');
});

afterEach(() => {
  cleanup();
  sessionStorage.clear();
  window.history.replaceState(null, '', '/');
});

test('hashPath extracts route paths and falls back to /', () => {
  expect(hashPath('')).toBe('/');
  expect(hashPath('#')).toBe('/');
  expect(hashPath('#/computer')).toBe('/computer');
  expect(hashPath('#/dark/computer')).toBe('/dark/computer');
  expect(hashPath('#invalid')).toBe('/');
});

test('routeHref adds # only when hash routing is enabled', () => {
  expect(routeHref('/computer', false)).toBe('/computer');
  expect(routeHref('/computer', true)).toBe('#/computer');
});

test('static Home shows only AI and local play entries', () => {
  const fake = createFakeConnection();
  render(<Home connection={fake.connection} staticOnly />);

  expect(screen.getByRole('link', { name: '和電腦下棋' })).toBeTruthy();
  expect(screen.getByRole('link', { name: '同一台裝置雙人對弈' })).toBeTruthy();
  expect(screen.getByRole('link', { name: '和電腦玩暗棋' })).toBeTruthy();
  expect(screen.getByRole('link', { name: '同一台裝置玩暗棋' })).toBeTruthy();
  expect(screen.getByText('目前為靜態試玩版，開放電腦對戰與同機雙人對弈。')).toBeTruthy();

  expect(screen.queryByRole('link', { name: '開始配對' })).toBeNull();
  expect(screen.queryByRole('button', { name: '建立房間' })).toBeNull();
  expect(screen.queryByRole('button', { name: '加入房間' })).toBeNull();
  expect(screen.queryByRole('link', { name: '觀戰' })).toBeNull();
  expect(screen.queryByRole('link', { name: '我的戰績' })).toBeNull();
  expect(screen.queryByRole('link', { name: '隱私說明' })).toBeNull();
  expect(fake.sent).toEqual([]);
});

test('static App routes via hash and falls back to Home for online routes', () => {
  const fake = createFakeConnection();
  render(<App connection={fake.connection} staticOnly />);

  expect(screen.getByRole('heading', { name: '請將裝置轉為橫向' })).toBeTruthy();

  act(() => navigate('/computer', { useHash: true }));
  expect(window.location.hash).toBe('#/computer');
  expect(screen.getByRole('heading', { name: '和電腦下棋' })).toBeTruthy();

  act(() => navigate('/dark/computer', { replace: true, useHash: true }));
  expect(window.location.hash).toBe('#/dark/computer');
  expect(screen.getByRole('heading', { name: '和電腦玩暗棋' })).toBeTruthy();

  act(() => {
    window.location.hash = '#/ranked';
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  });
  expect(screen.getByRole('heading', { name: '象棋', level: 1 })).toBeTruthy();
  expect(screen.getByText('目前為靜態試玩版，開放電腦對戰與同機雙人對弈。')).toBeTruthy();

  act(() => {
    window.location.hash = '#/room/123456';
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  });
  expect(screen.getByText('目前為靜態試玩版，開放電腦對戰與同機雙人對弈。')).toBeTruthy();
  expect(fake.sent).toEqual([]);
});

test('static App renders local games when navigating through links', () => {
  const fake = createFakeConnection();
  render(<App connection={fake.connection} staticOnly />);

  fireEvent.click(screen.getByRole('link', { name: '同一台裝置雙人對弈' }));
  expect(window.location.hash).toBe('#/local');
  expect(screen.getByRole('status').textContent).toContain('輪到紅方');

  fireEvent.click(screen.getByRole('link', { name: '象棋' }));
  fireEvent.click(screen.getByRole('link', { name: '同一台裝置玩暗棋' }));
  expect(window.location.hash).toBe('#/dark');
  expect(screen.getAllByRole('button', { name: /^蓋住的棋子/ })).toHaveLength(32);
  expect(fake.sent).toEqual([]);
});

test('standalone PWA cold launch redirects deep hash to lobby once per session', () => {
  const original = Object.getOwnPropertyDescriptor(navigator, 'standalone');
  Object.defineProperty(navigator, 'standalone', { value: true, configurable: true });
  try {
    window.history.replaceState(null, '', '#/dark/computer');
    const fake = createFakeConnection();
    render(<App connection={fake.connection} staticOnly />);

    expect(window.location.hash).toBe('#/');
    expect(screen.getByRole('link', { name: '和電腦下棋' })).toBeTruthy();
    expect(screen.getByRole('link', { name: '和電腦玩暗棋' })).toBeTruthy();

    fireEvent.click(screen.getByRole('link', { name: '和電腦玩暗棋' }));
    expect(window.location.hash).toBe('#/dark/computer');
    expect(screen.getByRole('heading', { name: '和電腦玩暗棋' })).toBeTruthy();
  } finally {
    if (original) Object.defineProperty(navigator, 'standalone', original);
    else delete (navigator as Navigator & { standalone?: boolean }).standalone;
  }
});
