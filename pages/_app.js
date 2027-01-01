import React from "react";
import "../styles/fonts.css";
import "../styles/tailwind.css";
import "../styles/leva.css";
import AccountGate from "../components/account/AccountGate";
import { ChatProvider } from "../context/ChatContext";
import { UIContextProvider } from "../context/UIContext";
import { ThemeProvider } from "styled-components";
import theme from "../styles/theme";
import GlobalStyles from "../styles/GlobalStyles";

export default function MyApp({ Component, pageProps }) {
  return (
    <React.StrictMode>
      {" "}
      <ThemeProvider theme={theme}>
        <GlobalStyles />
        <UIContextProvider>
          <AccountGate>
            <ChatProvider>
              <Component {...pageProps} />
            </ChatProvider>
          </AccountGate>
        </UIContextProvider>
      </ThemeProvider>
    </React.StrictMode>
  );
}
