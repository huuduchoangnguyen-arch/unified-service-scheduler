import { TestBed } from '@angular/core/testing';
import { MatSnackBar } from '@angular/material/snack-bar';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ERROR_TOAST_DURATION_MS, SUCCESS_TOAST_DURATION_MS } from '../../contracts/constants';
import { TOAST_PANEL_CLASSES, ToastService } from './toast.service';

describe('ToastService', () => {
  let service: ToastService;
  let snackBar: MatSnackBar;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(ToastService);
    snackBar = TestBed.inject(MatSnackBar);
  });

  it('opens success toast at the top-center with success styling classes', () => {
    const openSpy = vi.spyOn(snackBar, 'open');

    service.showSuccess('Booking confirmed!');

    expect(openSpy).toHaveBeenCalledWith('Booking confirmed!', 'Dismiss', {
      duration: SUCCESS_TOAST_DURATION_MS,
      verticalPosition: 'top',
      horizontalPosition: 'center',
      panelClass: [TOAST_PANEL_CLASSES.BASE, TOAST_PANEL_CLASSES.SUCCESS],
      politeness: 'polite',
    });
  });

  it('opens error toast at the top-center with error styling classes', () => {
    const openSpy = vi.spyOn(snackBar, 'open');

    service.showError('Unable to confirm booking.');

    expect(openSpy).toHaveBeenCalledWith('Unable to confirm booking.', 'Dismiss', {
      duration: ERROR_TOAST_DURATION_MS,
      verticalPosition: 'top',
      horizontalPosition: 'center',
      panelClass: [TOAST_PANEL_CLASSES.BASE, TOAST_PANEL_CLASSES.ERROR],
      politeness: 'assertive',
    });
  });
});
