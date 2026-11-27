-- ============================================================
-- 20261126000022_ranking_turma_professor.sql
-- Ranking da turma na área do professor, com os nomes dos alunos.
--
-- Mesma pontuação de ranking_turma (migração 14): média de
-- WPM × precisão ÷ 100 dos 20 treinos concluídos mais recentes desde que
-- o aluno entrou na turma (atividades da turma + trilha), respeitando a
-- transferência de conta. A diferença: devolve todos os alunos que
-- pontuaram, com nome, e só para o professor dono da turma.
-- ranking_turma (alunos, anônimo) não muda.
--
-- Não apaga nem altera dados. Idempotente.
-- ============================================================

create or replace function public.ranking_turma_professor(p_turma_id bigint)
returns table (
  posicao int, aluno_id uuid, nome text, pontuacao numeric, ppm numeric,
  precisao numeric, treinos int, participantes int
)
language plpgsql stable security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not public.eh_professor_da_turma(p_turma_id) then
    raise exception 'Só o professor da turma vê o ranking com nomes.' using errcode = '42501';
  end if;
  return query
  with alunos as (
    select m.aluno_id, m.entrou_em, u.nome
    from public.matriculas m
    join public.usuarios u on u.id = m.aluno_id and u.ativo
    where m.turma_id = p_turma_id and m.ativa
  ),
  treinos as (
    select r.aluno_id, r.ppm, r.precisao,
      row_number() over (partition by r.aluno_id order by r.criado_em desc) as n
    from public.resultados r
    join alunos a on a.aluno_id = r.aluno_id
    left join public.exercicios e on e.id = r.exercicio_id
    where r.concluido
      and r.criado_em >= a.entrou_em
      and (r.turma_id = p_turma_id or (r.turma_id is null and e.nivel_trilha is not null))
      and not public.anterior_a_transferencia(r.aluno_id, r.criado_em)
  ),
  medias as (
    select t.aluno_id,
      round(avg(t.ppm * t.precisao / 100), 1) as pontos,
      round(avg(t.ppm), 1) as ppm_m,
      round(avg(t.precisao), 1) as prec_m,
      count(*)::int as qtd
    from treinos t
    where t.n <= 20
    group by t.aluno_id
  ),
  ordenado as (
    -- Mesmo desempate de ranking_turma, para as posições baterem com a tela do aluno.
    select m.*, row_number() over (order by m.pontos desc, m.prec_m desc, m.qtd desc, m.aluno_id)::int as pos,
      count(*) over ()::int as total
    from medias m
  )
  select o.pos, o.aluno_id, a.nome::text, o.pontos, o.ppm_m, o.prec_m, o.qtd, o.total
  from ordenado o
  join alunos a on a.aluno_id = o.aluno_id
  order by o.pos;
end;
$$;

revoke all on function public.ranking_turma_professor(bigint) from public, anon;
grant execute on function public.ranking_turma_professor(bigint) to authenticated;

notify pgrst, 'reload schema';
