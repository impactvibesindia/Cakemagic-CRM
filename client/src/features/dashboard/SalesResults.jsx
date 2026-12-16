import { useState } from 'react';
import { Card, ErrorNote, Loading, Segmented } from '../../components/ui.jsx';
import { api } from '../../lib/api.js';
import { useApp } from '../../lib/appContext.js';
import { RATINGS } from '../../lib/constants.js';
import { useData } from '../../lib/hooks.js';

function Numbers({ items }) {
  return (
    <dl className="result-numbers">
      {items.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

// From the first WhatsApp message to the handed-over cake, counted from the records themselves.
export default function SalesResults() {
  const { version, money, navigate } = useApp();
  const [days, setDays] = useState('30');
  const { data, error, loading } = useData((signal) => api.get(`/dashboard/sales?days=${days}`, { signal }), [days, version]);

  return (
    <>
      <div className="results-head">
        <h2>Sales and orders</h2>
        <Segmented
          value={days}
          onChange={setDays}
          options={[
            { value: '7', label: '7 days' },
            { value: '30', label: '30 days' },
            { value: '90', label: '90 days' },
          ]}
        />
      </div>
      <ErrorNote error={error} />
      {!data && loading && <Loading />}
      {data && (
        <>
          <div className="grid grid-3">
            <Card
              title="Enquiries"
              action={
                <button type="button" className="link" onClick={() => navigate('leads')}>
                  Open leads
                </button>
              }
            >
              <Numbers
                items={[
                  ['New enquiries', data.leads.enquiries],
                  ['From WhatsApp', data.leads.whatsapp],
                  ['With a salesperson', data.leads.assigned],
                  ['Waiting for one now', data.leads.unassigned],
                  ['Became orders', data.leads.won],
                  ['Lost', data.leads.lost],
                  ['Conversion', data.leads.conversion === null ? '-' : `${data.leads.conversion}%`],
                ]}
              />
            </Card>
            <Card title="Quotations and money">
              <Numbers
                items={[
                  ['Quotations sent', data.quotations.sent],
                  ['Worth', money(data.quotations.value)],
                  ['Accepted', data.quotations.accepted],
                  ['Payments waiting', data.payments.pending],
                  ['Amount waiting', money(data.payments.pendingAmount)],
                  ['Money received', money(data.payments.received)],
                ]}
              />
            </Card>
            <Card
              title="Orders"
              action={
                <button type="button" className="link" onClick={() => navigate('orders')}>
                  Open orders
                </button>
              }
            >
              <Numbers
                items={[
                  ['Orders taken', data.orders.made],
                  ['Confirmed now', data.orders.confirmed],
                  ['In production now', data.orders.production],
                  ['Ready for pickup', data.orders.readyPickup],
                  ['Waiting for delivery', data.orders.pendingDelivery],
                  ['Out for delivery', data.orders.outForDelivery],
                  ['Completed', data.orders.completed],
                ]}
              />
            </Card>
          </div>
          <div className="grid grid-2-1">
            <Card title="Salespeople" subtitle="Leads they got and orders they closed" padded={false}>
              {data.team.length === 0 ? (
                <p className="card-note muted small">Nobody got a lead in this time.</p>
              ) : (
                <div className="table-scroll">
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Name</th>
                        <th className="num">Leads</th>
                        <th className="num">Won</th>
                        <th className="num">Lost</th>
                        <th className="num">Conversion</th>
                        <th className="num">Orders worth</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.team.map((row) => (
                        <tr key={row._id} className="no-click">
                          <td>{row.name}</td>
                          <td className="num">{row.leads}</td>
                          <td className="num">{row.won}</td>
                          <td className="num">{row.lost}</td>
                          <td className="num">{row.conversion === null ? '-' : `${row.conversion}%`}</td>
                          <td className="num">{money(row.value)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
            <Card
              title="Feedback"
              action={
                data.openTasks > 0 && (
                  <button type="button" className="link" onClick={() => navigate('care')}>
                    {data.openTasks} to settle
                  </button>
                )
              }
            >
              <ul className="rating-bars">
                {data.feedback.map((row) => {
                  const all = data.feedback.reduce((sum, r) => sum + r.count, 0);
                  return (
                    <li key={row.id}>
                      <span>{row.label}</span>
                      <i>
                        <b style={{ width: `${all ? (row.count / all) * 100 : 0}%`, background: RATINGS[row.id]?.color }} />
                      </i>
                      <strong>{row.count}</strong>
                    </li>
                  );
                })}
              </ul>
            </Card>
          </div>
        </>
      )}
    </>
  );
}
