import React, { useState, useEffect } from 'react'
import api from '../api'
import { useAuth } from '../context/AuthContext'

export const Overview = () => {
  const { user } = useAuth()
  const cacheKey = `tournaments_${user?.id}`

  const [tournaments, setTournaments] = useState(() =>
    JSON.parse(localStorage.getItem(cacheKey) || '[]')
  )
  const [total, setTotal] = useState(() =>
    JSON.parse(localStorage.getItem(cacheKey) || '[]').length
  )
  const [loading, setLoading] = useState(!localStorage.getItem(cacheKey))

  useEffect(() => {
    if (!user?.id) return

    api
      .get('/tournaments')
      .then((res) => {
        const list = Array.isArray(res.data) ? res.data : res.data.tournaments ?? []
        const count = Array.isArray(res.data) ? list.length : res.data.total ?? list.length
        setTournaments(list)
        setTotal(count)
        localStorage.setItem(cacheKey, JSON.stringify(list))
      })
      .catch((err) => console.error(err))
      .finally(() => setLoading(false))
  }, [user?.id, cacheKey])

  // Count tournaments per type
  const typeCounts = tournaments.reduce((acc, t) => {
    const key = t.type || 'unknown'
    acc[key] = (acc[key] || 0) + 1
    return acc
  }, {})

  if (loading) return <p>Loading...</p>

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-lg font-bold">Overview</h1>

      {/* Total */}
      <div className="border theme-border p-6 rounded-md theme-hover theme-card">
        <p className="text-sm text-gray-500">Total tournaments</p>
        <p className="text-3xl font-black">{total}</p>
      </div>

      {/* Count by type */}
      <div className=" gap-4 w-full flex flex-row   ">
        {Object.entries(typeCounts).map(([type, count]) => (
          <div key={type} className="flex flex-row justify-between w-full theme-hover theme-card rounded-md p-4 space-y-3 border theme-border">
            <div className='flex flex-col gap-5'>
              <span className="capitalize text-gray-500 ">{type}</span>
              <span className="font-bold text-3xl text-center">{count}</span>
            </div>
          </div>
        ))}
      </div>

      <div className='flex flex-col pt-5'>
        <h1 className='flex flex-col gap-2'>
          Reminder:
          <span> - show tournament anlytics</span>
          <span> - show AI chatbot</span>
          <span> - show Policies </span>
          <span> - Add more precise Explaination of the tournament</span>
          <span> - Add Confirmation popup in the delete and signout buttons</span>
          <span> - Implement Lower bracket and upper braket type tournament</span>
          <span> - Implement Openplay backend andfrontend</span>
          <span> - Add delay animation this web</span>
        </h1>
      </div>
    </div>
  )
}