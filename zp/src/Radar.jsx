import React from 'react'

function Radar({ contacts, stats }) {
  const activeContacts = [...contacts].sort((a, b) => {
    return (a.name || '').localeCompare(b.name || '')
  })

  return (
    <div className="overlay-card radar-layout">
      <div className="overlay-header">
        <div>
          <p className="eyebrow">Radar</p>
          <h2>Entities</h2>
        </div>
        <div className="status-strip">
          <span>{activeContacts.length} entities</span>
          <span>Last sync {stats.lastUpdateAt || '--:--:--'}</span>
        </div>
      </div>

      <section className="radar-panel radar-panel-compact">
        <div className="radar-table">
          <div className="radar-row radar-row-head">
            <span>Display Name</span>
            <span>Object ID</span>
          </div>

          {activeContacts.length === 0 ? (
            <div className="log-empty">Waiting for `entity_snapshot` events...</div>
          ) : (
            activeContacts.map((entity) => (
              <div key={entity.id} className="radar-row">
                <span>{entity.name || '(no name)'}</span>
                <span>{entity.id}</span>
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  )
}

export default Radar
