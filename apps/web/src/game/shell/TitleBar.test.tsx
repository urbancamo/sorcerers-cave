import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { TitleBar } from './TitleBar';

const bar = (over = {}) => {
  const onLeft = vi.fn();
  const onRight = vi.fn();
  render(<TitleBar left={null} right={null} testMode={false} onLeft={onLeft} onRight={onRight} {...over} />);
  return { onLeft, onRight };
};

describe('TitleBar', () => {
  it('shows the area cards left out of the whole pack, just before the card panel icon', () => {
    bar({ deck: { left: 42, total: 60 } });
    const count = screen.getByTestId('tb-deck');
    expect(count).toHaveTextContent('42/60');
    expect(count.nextElementSibling).toBe(screen.getByRole('button', { name: 'Card panel' }));
    expect(count).not.toHaveClass('low');
    expect(screen.getByRole('button', { name: 'Card panel' })).not.toHaveClass('low');
  });

  it('turns the count and the card panel icon red once fewer than 10 cards are left', () => {
    bar({ deck: { left: 9, total: 60 } });
    expect(screen.getByTestId('tb-deck')).toHaveClass('low');
    expect(screen.getByRole('button', { name: 'Card panel' })).toHaveClass('low');
  });

  it('is not red at exactly 10 cards left', () => {
    bar({ deck: { left: 10, total: 60 } });
    expect(screen.getByTestId('tb-deck')).not.toHaveClass('low');
  });

  it('shows the title and the party, inventory, card and settings icons', () => {
    bar();
    expect(screen.getByText("SORCERER'S CAVE")).toBeInTheDocument();
    for (const name of ['Party', 'Inventory', 'Card panel', 'Settings', 'Exit']) {
      expect(screen.getByRole('button', { name })).toBeInTheDocument();
    }
  });

  it('shows the T icon only in test mode', () => {
    bar();
    expect(screen.queryByRole('button', { name: 'Test panel' })).toBeNull();
  });

  it('shows the T icon when test mode is on', () => {
    bar({ testMode: true });
    expect(screen.getByRole('button', { name: 'Test panel' })).toBeInTheDocument();
  });

  it('toggles the test panel on its own, whatever the slots hold', () => {
    const onTest = vi.fn();
    bar({ testMode: true, testOpen: true, right: 'card', onTest });
    const t = screen.getByRole('button', { name: 'Test panel' });
    expect(t).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Card panel' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(t);
    expect(onTest).toHaveBeenCalledOnce();
  });

  it('reports presses and marks the active icon', () => {
    const { onLeft, onRight } = bar({ left: 'party', right: 'settings' });
    expect(screen.getByRole('button', { name: 'Party' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Inventory' })).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(screen.getByRole('button', { name: 'Inventory' }));
    fireEvent.click(screen.getByRole('button', { name: 'Card panel' }));
    expect(onLeft).toHaveBeenCalledWith('inventory');
    expect(onRight).toHaveBeenCalledWith('card');
  });
});

describe('TitleBar in a fight', () => {
  it('turns the party and inventory icons off, leaving the right-hand icons', () => {
    bar({ inFight: true });
    expect(screen.getByRole('button', { name: 'Party' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Inventory' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Card panel' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Settings' })).toBeEnabled();
  });
});

describe('TitleBar — full screen', () => {
  const setSupport = (enabled: boolean) => Object.defineProperty(document, 'fullscreenEnabled', { value: enabled, configurable: true });

  it('requests full screen from the page, and is absent where the browser has none', () => {
    setSupport(true);
    const request = vi.fn().mockResolvedValue(undefined);
    document.documentElement.requestFullscreen = request;
    bar();
    fireEvent.click(screen.getByRole('button', { name: 'Full screen' }));
    expect(request).toHaveBeenCalledOnce();
    setSupport(false);
    document.body.innerHTML = '';
    bar();
    expect(screen.queryByRole('button', { name: /full screen/i })).toBeNull();
  });
});

describe('TitleBar bug icon', () => {
  it('is shown in an ordinary game and in test mode', () => {
    bar();
    expect(screen.getByRole('button', { name: 'Report a bug' })).toBeInTheDocument();
  });

  it('is still shown, beside the T icon, in test mode', () => {
    bar({ testMode: true });
    expect(screen.getByRole('button', { name: 'Report a bug' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Test panel' })).toBeInTheDocument();
  });

  it('calls onBug and is not disabled during a fight', () => {
    const onBug = vi.fn();
    bar({ onBug, inFight: true });
    const b = screen.getByRole('button', { name: 'Report a bug' });
    expect(b).not.toBeDisabled();
    fireEvent.click(b);
    expect(onBug).toHaveBeenCalledOnce();
  });
});
