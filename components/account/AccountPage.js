// A card in the middle of the page, for someone who is not in the app yet.
export default function AccountPage({ title, children }) {
  return (
    <div className="chat-ui dark">
      <main className="chat-scroll fixed inset-0 flex overflow-y-auto bg-background p-4">
        <div className="m-auto flex w-full max-w-[24rem] flex-col gap-4 rounded-xl border border-border bg-card p-6">
          <h1 className="m-0 text-xl font-bold">{title}</h1>

          {children}
        </div>
      </main>
    </div>
  );
}
