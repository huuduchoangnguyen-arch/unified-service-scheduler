import { inject, Injectable } from '@angular/core';
import { MatSnackBar, MatSnackBarRef, TextOnlySnackBar } from '@angular/material/snack-bar';
import { ERROR_TOAST_DURATION_MS, SUCCESS_TOAST_DURATION_MS } from '../../contracts/constants';

export const TOAST_PANEL_CLASSES = {
  BASE: 'toast-snackbar',
  SUCCESS: 'toast-success',
  ERROR: 'toast-error',
} as const;

@Injectable({ providedIn: 'root' })
export class ToastService {
  private readonly snackBar = inject(MatSnackBar);

  showSuccess(message: string, action = 'Dismiss'): MatSnackBarRef<TextOnlySnackBar> {
    return this.snackBar.open(message, action, {
      duration: SUCCESS_TOAST_DURATION_MS,
      verticalPosition: 'top',
      horizontalPosition: 'center',
      panelClass: [TOAST_PANEL_CLASSES.BASE, TOAST_PANEL_CLASSES.SUCCESS],
      politeness: 'polite',
    });
  }

  showError(message: string, action = 'Dismiss'): MatSnackBarRef<TextOnlySnackBar> {
    return this.snackBar.open(message, action, {
      duration: ERROR_TOAST_DURATION_MS,
      verticalPosition: 'top',
      horizontalPosition: 'center',
      panelClass: [TOAST_PANEL_CLASSES.BASE, TOAST_PANEL_CLASSES.ERROR],
      politeness: 'assertive',
    });
  }
}
