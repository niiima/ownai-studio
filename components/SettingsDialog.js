import { useContext } from "react";

import { Dialog } from "radix-ui";

import { Button } from "@/components/ui/button";

import AccountContext from "../context/AccountContext";

import AccountSettings from "./Settings/AccountSettings";
import CommandSettings from "./Settings/CommandSettings";
import LockSettings from "./Settings/LockSettings";
import ModelSettings from "./Settings/ModelSettings";
import PictureSettings from "./Settings/PictureSettings";
import RoleSettings from "./Settings/RoleSettings";
import UserSettings from "./Settings/UserSettings";

/*
 * The account and the roles, and for admins the users, the default model server and the
 * models. onAdded: gets the engine of a new model. Mounted only while open.
 */
export default function SettingsDialog({ onAdded, onClose }) {
  const { isAdmin } = useContext(AccountContext);

  return (
    <Dialog.Root open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <div className="chat-ui dark">
          <Dialog.Overlay className="fixed inset-0 z-200 bg-black/60" />

          <Dialog.Content
            aria-describedby={undefined}
            className="chat-scroll fixed top-1/2 left-1/2 z-210 flex max-h-[calc(100dvh-2rem)] w-[min(440px,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 flex-col gap-4 overflow-y-auto rounded-xl border border-border bg-card p-4 text-xs outline-none"
          >
            <Dialog.Title className="text-sm font-bold">
              Settings
            </Dialog.Title>

            <AccountSettings />
            <LockSettings />
            <RoleSettings />

            {isAdmin && (
              <>
                <UserSettings />
                <ModelSettings onAdded={onAdded} />
                <PictureSettings />
                <CommandSettings />
              </>
            )}

            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="self-end"
              onClick={onClose}
            >
              Close
            </Button>
          </Dialog.Content>
        </div>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
