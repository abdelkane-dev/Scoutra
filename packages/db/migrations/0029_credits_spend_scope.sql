-- Relu à la main (revue B5). Portée `credits:spend` : les clés existantes qui pouvaient dépenser
-- (index:read ou missions:write) la reçoivent pour ne rien casser ; les nouvelles la choisissent.
-- api_tokens est en FORCE ROW LEVEL SECURITY : la retirer le temps de la mise à jour, sinon le
-- propriétaire ne voit aucune ligne. La migration est transactionnelle.
ALTER TABLE api_tokens NO FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
UPDATE api_tokens SET scopes = array_append(scopes, 'credits:spend')
  WHERE scopes && ARRAY['index:read', 'missions:write']::text[]
    AND NOT ('credits:spend' = ANY (scopes));
--> statement-breakpoint
ALTER TABLE api_tokens FORCE ROW LEVEL SECURITY;
