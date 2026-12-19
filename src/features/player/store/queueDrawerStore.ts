import { create } from "zustand";

interface QueueDrawerState {
  open: boolean;
  setOpen: (open: boolean) => void;
  openQueue: () => void;
  closeQueue: () => void;
  toggleQueue: () => void;
}

/** Lets the dashboard hero open the queue drawer owned by AppFrame. */
export const useQueueDrawerStore = create<QueueDrawerState>((set) => ({
  open: false,
  setOpen: (open) => set({ open }),
  openQueue: () => set({ open: true }),
  closeQueue: () => set({ open: false }),
  toggleQueue: () => set((state) => ({ open: !state.open })),
}));
