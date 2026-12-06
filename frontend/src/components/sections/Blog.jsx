import React, { useState } from 'react';
import { useTheme } from '../../context/ThemeContext';

const mockPosts = [
  {
    id: 1, title: '10 Tips for Making Meaningful Connections Online',
    excerpt: 'Discover how to build genuine relationships in the digital age with these proven strategies.',
    author: 'Bloop Team', date: '2026-02-15', readTime: '5 min',
    tag: 'Tips', tagColor: '#667eea',
    emoji: '🤝',
  },
  {
    id: 2, title: 'How to Stay Safe While Chatting with Strangers',
    excerpt: 'Your safety matters. Learn the best practices for protecting yourself while meeting new people online.',
    author: 'Safety Team', date: '2026-02-12', readTime: '4 min',
    tag: 'Safety', tagColor: '#22c55e',
    emoji: '🛡️',
  },
  {
    id: 3, title: 'The Art of Conversation: Breaking the Ice',
    excerpt: 'Struggling to start conversations? Here are creative icebreakers that actually work.',
    author: 'Community', date: '2026-02-10', readTime: '6 min',
    tag: 'Guide', tagColor: '#f5576c',
    emoji: '💬',
  },
  {
    id: 4, title: 'Chat Room Etiquette: Do\'s and Don\'ts',
    excerpt: 'Make the most of your chat room experience with these simple guidelines for great interactions.',
    author: 'Bloop Team', date: '2026-02-08', readTime: '3 min',
    tag: 'Etiquette', tagColor: '#4facfe',
    emoji: '📜',
  },
  {
    id: 5, title: 'Success Stories: Real Connections Made on Bloop',
    excerpt: 'Read inspiring stories from people who found lasting friendships and relationships through our platform.',
    author: 'Community', date: '2026-02-05', readTime: '7 min',
    tag: 'Stories', tagColor: '#764ba2',
    emoji: '❤️',
  }
];

export default function Blog() {
  const { darkMode } = useTheme();
  const [selectedPost, setSelectedPost] = useState(null);
  const [filter, setFilter] = useState('all');

  const textColor = darkMode ? '#fff' : '#1a1a2e';
  const subText = darkMode ? 'rgba(255,255,255,0.55)' : 'rgba(0,0,0,0.5)';
  const cardBg = darkMode ? 'rgba(255,255,255,0.06)' : '#fff';
  const inputBg = darkMode ? 'rgba(255,255,255,0.08)' : '#f8f9fa';
  const inputBorder = darkMode ? 'rgba(255,255,255,0.12)' : '#e0e0e0';

  const tags = ['all', ...new Set(mockPosts.map(p => p.tag))];
  const filtered = filter === 'all' ? mockPosts : mockPosts.filter(p => p.tag === filter);

  if (selectedPost) {
    return (
      <div style={{ padding: '24px', maxWidth: '720px', margin: '0 auto' }}>
        <button onClick={() => setSelectedPost(null)} style={{
          background: 'none', border: 'none', color: '#667eea',
          cursor: 'pointer', fontSize: '15px', fontWeight: '600', marginBottom: '24px',
          padding: 0, display: 'flex', alignItems: 'center', gap: '6px',
        }}>← Back to Blog</button>
        <div style={{ fontSize: '48px', marginBottom: '20px' }}>{selectedPost.emoji}</div>
        <h1 style={{ fontSize: '32px', fontWeight: '800', color: textColor, margin: '0 0 16px', lineHeight: 1.3 }}>
          {selectedPost.title}
        </h1>
        <div style={{ display: 'flex', gap: '16px', color: subText, fontSize: '14px', marginBottom: '32px' }}>
          <span>{selectedPost.author}</span>
          <span>•</span>
          <span>{selectedPost.date}</span>
          <span>•</span>
          <span>{selectedPost.readTime} read</span>
        </div>
        <div style={{ fontSize: '16px', lineHeight: 1.8, color: darkMode ? 'rgba(255,255,255,0.8)' : 'rgba(0,0,0,0.7)' }}>
          <p>{selectedPost.excerpt}</p>
          <p>This is a placeholder for the full blog post content. In a production environment,
            this would be loaded from a CMS or backend API with rich formatted content, images, and interactive elements.</p>
          <p>Stay tuned for more updates and tips from the Bloop team! 🚀</p>
        </div>
      </div>
    );
  }

  return (
    <div style={{ padding: '24px', maxWidth: '900px', margin: '0 auto' }}>
      <div style={{ marginBottom: '32px' }}>
        <h1 style={{ fontSize: '28px', fontWeight: '800', color: textColor, margin: '0 0 8px' }}>Blog</h1>
        <p style={{ color: subText, fontSize: '15px', margin: 0 }}>Tips, guides, and stories from our community</p>
      </div>

      {/* Filter tags */}
      <div style={{ display: 'flex', gap: '8px', marginBottom: '24px', flexWrap: 'wrap' }}>
        {tags.map(t => (
          <button key={t} onClick={() => setFilter(t)} style={{
            padding: '8px 18px', borderRadius: '20px', border: 'none',
            cursor: 'pointer', fontSize: '13px', fontWeight: '600',
            transition: 'all 0.3s',
            background: filter === t ? 'linear-gradient(135deg, #667eea, #764ba2)' : inputBg,
            color: filter === t ? '#fff' : subText,
          }}>
            {t === 'all' ? 'All Posts' : t}
          </button>
        ))}
      </div>

      {/* Posts */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
        {filtered.map(post => (
          <div key={post.id} onClick={() => setSelectedPost(post)} style={{
            background: cardBg, borderRadius: '20px', padding: '28px',
            border: `1px solid ${inputBorder}`, cursor: 'pointer',
            transition: 'all 0.3s', display: 'flex', gap: '20px', alignItems: 'flex-start',
          }}
          onMouseEnter={e => { e.currentTarget.style.transform = 'translateY(-3px)'; e.currentTarget.style.boxShadow = '0 12px 40px rgba(102,126,234,0.1)'; }}
          onMouseLeave={e => { e.currentTarget.style.transform = 'translateY(0)'; e.currentTarget.style.boxShadow = 'none'; }}
          >
            <div style={{
              width: '56px', height: '56px', borderRadius: '16px',
              background: inputBg, display: 'flex', alignItems: 'center',
              justifyContent: 'center', fontSize: '28px', flexShrink: 0,
            }}>{post.emoji}</div>
            <div style={{ flex: 1 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '8px' }}>
                <span style={{
                  fontSize: '11px', fontWeight: '700', padding: '4px 10px',
                  borderRadius: '8px', background: `${post.tagColor}18`, color: post.tagColor,
                }}>{post.tag}</span>
                <span style={{ fontSize: '12px', color: subText }}>{post.readTime} read</span>
              </div>
              <h2 style={{ fontSize: '18px', fontWeight: '700', color: textColor, margin: '0 0 8px', lineHeight: 1.4 }}>
                {post.title}
              </h2>
              <p style={{ fontSize: '14px', color: subText, margin: '0 0 10px', lineHeight: 1.5 }}>
                {post.excerpt}
              </p>
              <div style={{ fontSize: '12px', color: subText }}>
                {post.author} • {post.date}
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}