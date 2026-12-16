"""Importer un token Instagram généré manuellement dans Meta (Generate access token)
vers Supabase / agence_channels.

Usage : ajouter dans .env local :
  META_IG_TOKEN=EAA...
Puis : python tools/qa/import_meta_token.py

Le script détecte le type de token :
- Business Integration System User token (Unified Login) -> graph.facebook.com, /me/assigned_instagram_accounts
- Instagram Login token -> graph.instagram.com /me
Il enregistre le canal instagram du tenant studio-agence et abonne le compte aux webhooks.
"""
import json
import os
import sys
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
env = {}
for line in (ROOT / '.env').read_text(encoding='utf-8', errors='replace').splitlines():
    line = line.strip()
    if not line or line.startswith('#') or '=' not in line:
        continue
    k, v = line.split('=', 1)
    env[k.strip()] = v.strip().strip('"').strip("'")

token = (env.get('META_IG_TOKEN') or env.get('META_INSTAGRAM_TOKEN') or '').strip()
if not token:
    print('META_IG_TOKEN absent du .env local.')
    print('Ajoute META_IG_TOKEN=EAA... (Meta -> app -> Use cases -> Manage messaging & content on Instagram -> Customize -> API setup with Unified login -> Generate access tokens), puis relance ce script.')
    sys.exit(2)

base = env.get('SUPABASE_URL', 'https://ynephuutnazdnjhsdlsy.supabase.co').replace('/rest/v1', '').rstrip('/')
key = env.get('SUPABASE_SERVICE_ROLE_KEY', '')
headers = {'apikey': key, 'Authorization': 'Bearer ' + key, 'Content-Type': 'application/json', 'Prefer': 'resolution=merge-duplicates,return=representation'}


def get(url, params):
    u = url + '?' + urllib.parse.urlencode(params)
    try:
        with urllib.request.urlopen(u, timeout=30) as r:
            return r.status, json.loads(r.read().decode('utf-8', 'replace'))
    except urllib.error.HTTPError as e:
        try:
            return e.code, json.loads(e.read().decode('utf-8', 'replace'))
        except Exception:
            return e.code, {}
    except Exception as e:
        return 'ERR', {'error': str(e)}


def post(url, params):
    try:
        req = urllib.request.Request(url, data=urllib.parse.urlencode(params).encode(), headers={'Content-Type': 'application/x-www-form-urlencoded'}, method='POST')
        with urllib.request.urlopen(req, timeout=30) as r:
            return r.status, json.loads(r.read().decode('utf-8', 'replace'))
    except urllib.error.HTTPError as e:
        try:
            return e.code, json.loads(e.read().decode('utf-8', 'replace'))
        except Exception:
            return e.code, {}
    except Exception as e:
        return 'ERR', {'error': str(e)}


# 1) Détection du type de token
provider = None
ig = None
info = {}
st, j = get('https://graph.facebook.com/v27.0/me', {'fields': 'client_business_id', 'access_token': token})
if st == 200 and j.get('client_business_id') is not None:
    provider = 'unified_login'
    info['client_business_id'] = j.get('client_business_id')
    st2, j2 = get('https://graph.facebook.com/v27.0/me/assigned_instagram_accounts', {'fields': 'id,username', 'access_token': token})
    accounts = j2.get('data') if isinstance(j2, dict) else None
    if st2 == 200 and accounts:
        ig = accounts[0]
    else:
        print('Token Unified Login accepté mais aucun compte Instagram partagé (assigned_instagram_accounts vide).', st2, json.dumps(j2)[:300])
else:
    st3, j3 = get('https://graph.instagram.com/v21.0/me', {'fields': 'id,username,name', 'access_token': token})
    if st3 == 200 and j3.get('id'):
        provider = 'instagram_login'
        ig = {'id': str(j3.get('id')), 'username': j3.get('username', '')}
        info['name'] = j3.get('name', '')
    else:
        print('Token non reconnu (ni Unified Login / BISU, ni Instagram Login).')
        print('Unified:', st, json.dumps(j)[:300])
        print('Instagram Login:', st3, json.dumps(j3)[:300])
        sys.exit(3)

if not ig or not ig.get('id'):
    print('Impossible de déterminer le compte Instagram lié au token.')
    sys.exit(4)

ig_id = str(ig['id'])
username = ig.get('username', '')
print('provider=', provider, 'ig_id=', ig_id, 'username=', username, 'business=', info.get('client_business_id'))

# 2) Tenant + agent
def sb(method, path, body=None, prefer=None):
    h = dict(headers)
    if prefer:
        h['Prefer'] = prefer
    req = urllib.request.Request(base + '/rest/v1/' + path, data=(json.dumps(body).encode() if body is not None else None), headers=h, method=method)
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            txt = r.read().decode('utf-8', 'replace')
            return r.status, (json.loads(txt) if txt else None)
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode('utf-8', 'replace')[:300]


st, tenants = sb('GET', 'agence_tenants?slug=eq.studio-agence&select=id&limit=1')
if st != 200 or not tenants:
    print('Tenant studio-agence introuvable'); sys.exit(5)
tenant_id = tenants[0]['id']
st, agents = sb('GET', f'agence_agents?tenant_id=eq.{tenant_id}&agent_key=eq.instagram_dm&select=id&limit=1')
if isinstance(agents, list) and agents:
    agent_id = agents[0]['id']
else:
    st, created = sb('POST', 'agence_agents?on_conflict=tenant_id,agent_key', {'tenant_id': tenant_id, 'agent_key': 'instagram_dm', 'nom': 'Instagram DM & commentaires', 'statut': 'actif'}, 'resolution=merge-duplicates,return=representation')
    agent_id = (created[0]['id'] if isinstance(created, list) and created else created.get('id'))

# 3) Abonner le compte aux webhooks (best effort)
subscribed = False
try:
    if provider == 'unified_login':
        s, r = post(f'https://graph.facebook.com/v27.0/{ig_id}/subscribed_apps', {'subscribed_fields': 'messages,comments,mentions,messaging_postbacks,message_reactions', 'access_token': token})
    else:
        s, r = post(f'https://graph.facebook.com/v21.0/{ig_id}/subscribed_apps', {'subscribed_fields': 'messages,comments,mentions,messaging_postbacks,message_reactions', 'access_token': token})
    subscribed = s == 200
    print('subscribe_ig=', s, json.dumps(r)[:160])
except Exception as e:
    print('subscribe_ig err', e)

# 4) Enregistrer le canal
config = {
    'provider': provider, 'meta_user_id': ig_id, 'ig_user_id': ig_id, 'ig_username': username,
    'client_business_id': info.get('client_business_id'),
    'access_token': token, 'token_expires_at': None,
    'scopes': ['instagram_basic', 'instagram_manage_messages', 'instagram_manage_comments'],
    'subscribed': subscribed, 'source': 'manual_token_import', 'connected_at': __import__('datetime').datetime.utcnow().isoformat() + 'Z',
}
row = {'tenant_id': tenant_id, 'agent_id': agent_id, 'canal': 'instagram', 'external_id': ig_id, 'config': config, 'statut': 'actif'}
st, res = sb('POST', 'agence_channels?on_conflict=tenant_id,agent_id,canal', row, 'resolution=merge-duplicates,return=representation')
print('channel_save=', st, (json.dumps(res)[:180] if not isinstance(res, str) else res))
