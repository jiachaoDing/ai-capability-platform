import { Navigate, useLocation, useParams } from 'react-router-dom';

export default function MarketplaceRoute() {
  const { category } = useParams();
  const { search, hash } = useLocation();
  const previous = new URLSearchParams(search);
  const next = new URLSearchParams({ kind: 'agent' });
  if (category) next.set('category', category);
  for (const [key, value] of previous) {
    if (key !== 'kind' && key !== 'category' && key !== 'view') next.append(key, value);
  }
  return <Navigate to={{ pathname: '/capability-hub', search: next.toString(), hash }} replace />;
}
