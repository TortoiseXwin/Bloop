import React from 'react';
import ExpertConnectPage from '../ExpertConnectPage';
import { useTheme } from '../../../context/ThemeContext';

export default function ChatConnectPage(props) {
  const darkMode = useTheme();
  return <ExpertConnectPage {...props} mode="chat" />;
}
