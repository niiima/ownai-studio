export const optionId = (listId, name) => `${listId}-${name}`;

/*
 * The commands that fit what is typed, above the message box. The text
 * keeps the focus: Composer handles the keys.
 */
export default function CommandMenu({ id, commands, active, onPick }) {
  return (
    <ul
      id={id}
      role="listbox"
      aria-label="Commands"
      className="absolute inset-x-0 bottom-full z-30 m-0 mb-2 list-none rounded-xl border border-border bg-card p-1 text-foreground shadow-lg"
    >
      {commands.map((command) => (
        <li
          key={command.name}
          id={optionId(id, command.name)}
          role="option"
          aria-selected={command === active}
          className="flex cursor-pointer flex-wrap items-baseline gap-x-2 rounded-md px-2.5 py-1.5 text-xs select-none hover:bg-muted aria-selected:bg-muted"
          // Keeps the focus in the text.
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => onPick(command)}
        >
          <span className="font-medium">/{command.name}</span>
          {command.hint && (
            <span className="text-muted-foreground">{command.hint}</span>
          )}
          <span className="ml-auto text-muted-foreground">{command.about}</span>
        </li>
      ))}
    </ul>
  );
}
