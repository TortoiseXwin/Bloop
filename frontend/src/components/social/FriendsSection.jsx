import React from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import Discover from '../discovery/Discover';
import Friends from './Friends';
import Messages from './Messages';
import { useTheme } from '../../context/ThemeContext';

const FriendsSection = () => {
  const { darkMode } = useTheme();

  return (
    <div style={{ paddingBottom: '100px', position: 'relative', zIndex: 1 }}>
      <Routes>
        <Route path="/" element={<Navigate to="/friends/discover" />} />
        <Route path="/discover" element={<Discover />} />
        <Route path="/list" element={<Friends />} />
        <Route path="/messages" element={<Messages />} />
      </Routes>
    </div>
  );
};

export default FriendsSection;
