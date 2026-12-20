import React from 'react'
import { HomeView } from '../home/HomeView.jsx'
import { CartContext } from '../../context/CartContext.jsx'
import { SavedContext } from '../../context/SavedContext.jsx'
import { AuthContext } from '../../context/AuthContext.jsx'

// Snapshot contexts for the existing visual renderer: no CartProvider or
// SavedProvider, storage, API mutation or commercial navigation is mounted.
const cart = Object.freeze({ canAdd: () => true, addItem: () => {}, addItemVerified: async () => {} })
const saved = Object.freeze({ isSaved: () => false, toggle: () => {} })
const guestAuth = Object.freeze({ user: null, token: null, authLoading: false, authError: '', isAuthenticated: false })
export default function HomePreview(props) {
  return <div inert="" aria-hidden="true"><AuthContext.Provider value={guestAuth}><CartContext.Provider value={cart}><SavedContext.Provider value={saved}><HomeView {...props} /></SavedContext.Provider></CartContext.Provider></AuthContext.Provider></div>
}
